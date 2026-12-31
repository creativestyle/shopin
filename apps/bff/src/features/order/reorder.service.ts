import { Injectable, Logger } from '@nestjs/common'
import {
  InsufficientStockError,
  LineItemNotSoldError,
} from '@core/contracts/cart/cart'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { ReorderResponse } from '@core/contracts/order/order'
import { markDegraded } from '@core/logger-config/request-record'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { CartService } from '../cart/cart.service'
import { OrderService } from './order.service'
import {
  planReorder,
  type ReorderLine,
  type ReorderPlan,
} from './reorder-planner'

@Injectable()
export class ReorderService {
  private readonly logger = new Logger(ReorderService.name)

  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly orderService: OrderService,
    private readonly cartService: CartService
  ) {}

  /** The order's still-sold lines added to the caller's active cart; an order that is not theirs is not found. */
  async reorder(orderId: string): Promise<ReorderResponse> {
    const order = await this.orderService.getOrder(orderId)
    const current = await this.cartService.getCart({ withInventory: false })
    const { productService } = this.dataSourceFactory.getServices()
    const statuses = await productService.getSaleStatus(
      order.lineItems.map(({ productId, variantId, sku }) => ({
        productId,
        variantId,
        sku,
      }))
    )
    const { toAdd, leftOut } = planReorder(
      order.lineItems,
      statuses,
      current?.lineItems
    )
    if (toAdd.length === 0) {
      return {
        cart: await this.cartService.getOrCreateCart(),
        leftOut: inOrder(leftOut),
        addedCount: 0,
      }
    }

    try {
      return {
        cart: await this.cartService.addLineItems(toAdd.map(toCartLine)),
        leftOut: inOrder(leftOut),
        addedCount: toAdd.length,
      }
    } catch (error) {
      if (!(error instanceof LineItemNotSoldError)) {
        throw error
      }
    }
    return this.addOneByOne(toAdd, leftOut)
  }

  /** Each line alone after the update was refused; once one is in, a failure leaves the rest out. */
  private async addOneByOne(
    lines: ReorderPlan['toAdd'],
    leftOut: ReorderPlan['leftOut']
  ): Promise<ReorderResponse> {
    let cart: CartResponse | undefined
    let addedCount = 0
    for (const [position, line] of lines.entries()) {
      try {
        const added = await this.addWithinStock(line, cart, leftOut)
        if (added) {
          cart = added
          addedCount++
        }
      } catch (error) {
        if (error instanceof LineItemNotSoldError) {
          report(leftOut, {
            name: line.name,
            reason: 'not-sold',
            index: line.index,
          })
          continue
        }
        // Nothing in the cart yet: a retry adds no line twice
        if (addedCount === 0) {
          throw error
        }
        markDegraded()
        this.logger.warn({ error }, 'Reorder stopped after some lines')
        for (const { name, index } of lines.slice(position)) {
          report(leftOut, { name, reason: 'not-added', index })
        }
        break
      }
    }
    return {
      cart: cart ?? (await this.cartService.getOrCreateCart()),
      leftOut: inOrder(leftOut),
      addedCount,
    }
  }

  /** Adds the line; past its stock, the part the stock leaves (reported), or nothing when none is left. */
  private async addWithinStock(
    line: ReorderPlan['toAdd'][number],
    cart: CartResponse | undefined,
    leftOut: ReorderPlan['leftOut']
  ): Promise<CartResponse | undefined> {
    try {
      return await this.cartService.addToCart(toCartLine(line))
    } catch (error) {
      if (!(error instanceof InsufficientStockError)) {
        throw error
      }
      const current =
        cart ?? (await this.cartService.getCart({ withInventory: false }))
      // Every line of the variant counts against its stock, gift lines too
      const held = (current?.lineItems ?? [])
        .filter(
          (held) =>
            held.productId === line.productId &&
            (held.variantId ?? null) === (line.variantId ?? null)
        )
        .reduce((sum, held) => sum + held.quantity, 0)
      const room = error.availableQuantity - held
      if (room > 0) {
        try {
          const added = await this.cartService.addToCart(
            toCartLine({ ...line, quantity: room })
          )
          report(leftOut, {
            name: line.name,
            reason: 'quantity-limit',
            index: line.index,
          })
          return added
        } catch (retryError) {
          if (!(retryError instanceof InsufficientStockError)) {
            throw retryError
          }
        }
      }
      report(leftOut, {
        name: line.name,
        reason: 'out-of-stock',
        index: line.index,
      })
      return undefined
    }
  }
}

const toCartLine = ({ productId, variantId, quantity }: ReorderLine) => ({
  productId,
  variantId,
  quantity,
})

/** The left-out lines in the order's line order, as the shopper reads them */
const inOrder = (leftOut: ReorderPlan['leftOut']) =>
  [...leftOut]
    .sort((a, b) => a.index - b.index)
    .map(({ name, reason }) => ({ name, reason }))

/** A reason found while adding a line replaces its planned one (a quantity limit) */
function report(
  leftOut: ReorderPlan['leftOut'],
  line: ReorderPlan['leftOut'][number]
) {
  const planned = leftOut.findIndex(({ index }) => index === line.index)
  if (planned === -1) {
    leftOut.push(line)
  } else {
    leftOut[planned] = line
  }
}

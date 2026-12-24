import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Scope,
  UnprocessableEntityException,
} from '@nestjs/common'
import type {
  ConfirmedPayment,
  PaidOrder,
  PaidOrderService as PaidOrderPort,
  RefusedPayment,
} from '@core/contracts/core/data-source-interfaces'
import { isSameAmount } from '@core/contracts/core/basic-price'
import {
  KeptRefusalReasonSchema,
  type OrderRefusal,
} from '@core/contracts/cart/payment-method'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderResponseSchema } from '@core/contracts/order/order'
import { orderOutOfStockResponse } from '@core/contracts/order/order-out-of-stock'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type {
  TransactionState,
  TransactionType,
} from '@commercetools/platform-sdk'
import { ServerClientService } from '@integrations/commercetools-core'
import { CartApiResponseSchema, type CartApiResponse } from '../schemas/cart'
import { OrderApiResponseSchema } from '../schemas/order'
import { attemptState, mapCartToResponse, refundMark } from '../mappers/cart'
import { mapOrderToResponse } from '../mappers/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { outOfStockLineIds } from '../helpers/out-of-stock-error'
import { fetchStockByKey, toStockKey } from '../helpers/inventory-stock'
import { toMaxQuantity } from '../helpers/variant-stock'
import { OrderService } from './order.service'

const expand = OrderService.ORDER_EXPAND

/** The transaction type of what the provider took. */
const taken = (payment: ConfirmedPayment): TransactionType =>
  payment.status === 'paid' ? 'Charge' : 'Authorization'

/** The cart's attempt for the provider's payment: its commercetools Payment, by `interfaceId`. */
const findAttempt = (cart: CartApiResponse, paymentId: string) =>
  cart.paymentInfo?.payments?.find(({ obj }) => obj?.interfaceId === paymentId)

/** The commercetools error codes of a refused order the shopper gets a reason for; stock has its own (outOfStock). */
const REFUSAL_REASONS = new Map<string | undefined, OrderRefusal['reason']>([
  ['MatchingPriceNotFound', 'missingPrice'],
  ['MissingTaxRateForCountry', 'missingTaxRate'],
  ['PriceChanged', 'cartChanged'],
])

/** A commercetools refusal as the port's: 409 the cart or payment changed, 400/422 refused for good, else as is. */
function refusal(error: unknown) {
  if (hasStatusCode(error) && error.statusCode === 409) {
    return new ConflictException('The cart or its payment changed')
  }
  // Refused for good (a discount no longer applies, stock checked at order). Anything else (no answer, 401/403,
  // 429, 5xx) may still succeed later, or needs an operator, not a refund
  if (
    hasStatusCode(error) &&
    (error.statusCode === 400 || error.statusCode === 422)
  ) {
    const { body } = error as { body?: { errors?: { code?: string }[] } }
    const reason = body?.errors
      ?.map(({ code }) => REFUSAL_REASONS.get(code))
      .find(Boolean)
    return new UnprocessableEntityException({
      message: 'The cart cannot be ordered',
      ...(reason && { reason }),
    })
  }
  return error
}

/**
 * A paid cart's order through the project API (the server client, `manage_orders`), with no shopper session: the
 * BFF calls it only for the cart the payment integration confirmed as paid. The order keeps the cart's customer or
 * anonymous id, so the shopper sees it as their own.
 */
@Injectable({ scope: Scope.REQUEST })
export class PaidOrderService implements PaidOrderPort {
  constructor(
    private readonly serverClientService: ServerClientService,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  private toOrder(body: unknown): OrderResponse {
    return OrderResponseSchema.parse(
      mapOrderToResponse(
        OrderApiResponseSchema.parse(body),
        this.languageProvider.getCurrentLanguage()
      )
    )
  }

  private async getRawCart(cartId: string) {
    try {
      const response = await this.serverClientService
        .getClient()
        .carts()
        .withId({ ID: cartId })
        .get({ queryArgs: { expand } })
        .execute()
      return response.body
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
  }

  /** The cart, or undefined when it is gone (commercetools deletes idle carts). */
  private async cartOrNone(cartId: string) {
    return this.getRawCart(cartId).catch((error: unknown) => {
      if (error instanceof NotFoundException) {
        return undefined
      }
      throw error
    })
  }

  /** The cart's attempt of the payment, else the Payment by itself: it outlives its cart. */
  private async attemptOf(cartId: string, paymentId: string) {
    const raw = await this.cartOrNone(cartId)
    // A Payment also leaves its cart when a method change raced its start
    const attempt =
      (raw && findAttempt(CartApiResponseSchema.parse(raw), paymentId)) ||
      (await this.findPayment(paymentId))
    return { raw, attempt }
  }

  /**
   * Records what the provider took, if not yet, and a release of it in state Initial (a Refund, or a
   * CancelAuthorization for an authorization) until markRefunded records it given back; one left Initial is for an
   * operator, a refund job or a connector. Then closes the cart to orders read before the mark (closeToOrders), unless
   * the payment was given back already. A mark still Initial on a cart ordered since is withdrawn (withdrawIfOrdered).
   * The reason (`refused`) is stored in the same request, as the Payment's status text (`paymentStatus.interfaceText`).
   */
  async markRefundDue(cartId: string, payment: RefusedPayment) {
    const { raw, attempt } = await this.attemptOf(cartId, payment.id)
    const state = attemptState(attempt?.obj)
    if (
      !attempt?.obj ||
      (await this.paidTheOrder(cartId, raw?.cartState, state, payment.id))
    ) {
      return
    }
    if (state === 'refundDue') {
      // Marked by an earlier call whose order may have landed after it
      if (raw?.cartState === 'Ordered') {
        await this.withdrawIfOrdered(cartId, payment)
        return
      }
      if (refundMark(attempt.obj)?.state === 'Success') {
        return
      }
    } else {
      const authorized = payment.status === 'authorized'
      try {
        await this.addTransactions(attempt.id, attempt.obj.version, payment, [
          ...(state === 'started'
            ? [{ type: taken(payment), state: 'Success' as const }]
            : []),
          {
            type: authorized ? 'CancelAuthorization' : 'Refund',
            state: 'Initial',
          },
        ])
      } catch (error) {
        throw refusal(error)
      }
    }
    if (raw?.cartState === 'Active') {
      await this.closeToOrders(cartId, raw.version, payment)
    }
  }

  /** Whether the attempt, recorded paid, is the one the cart's order names (findOrder). */
  private async paidTheOrder(
    cartId: string,
    cartState: string | undefined,
    state: string,
    paymentId: string
  ) {
    return (
      cartState === 'Ordered' &&
      state === 'paid' &&
      (await this.findOrder(cartId))?.paymentId === paymentId
    )
  }

  /**
   * Changes the cart's version from the one read before the mark: commercetools refuses an order of an older version,
   * so an order already being created with this payment fails and its retry finds the mark. A cart ordered meanwhile
   * may have been ordered by this payment (withdrawIfOrdered). A cart still active that keeps refusing the
   * recalculation (400) is left as it is: `settle` reads the order once more before it gives the payment back.
   */
  private async closeToOrders(
    cartId: string,
    version: number,
    payment: ConfirmedPayment
  ) {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.serverClientService
          .getClient()
          .carts()
          .withId({ ID: cartId })
          .post({ body: { version, actions: [{ action: 'recalculate' }] } })
          .execute()
        return
      } catch (error) {
        // 409: changed since read; 400: no longer active (ordered), or the recalculation refused
        const status = hasStatusCode(error) ? error.statusCode : undefined
        if (
          (status !== 409 && status !== 400) ||
          (attempt >= 3 && status === 409)
        ) {
          throw refusal(error)
        }
      }
      const now = await this.cartOrNone(cartId)
      if (now?.cartState === 'Ordered') {
        await this.withdrawIfOrdered(cartId, payment)
        return
      }
      if (now?.cartState !== 'Active') {
        return
      }
      if (attempt >= 3) {
        Logger.warn(
          `Cart ${cartId} refused its recalculation: not closed to orders`,
          PaidOrderService.name
        )
        return
      }
      version = now.version
    }
  }

  /**
   * Withdraws the attempt's mark, if still Initial, when the cart's order names no payment: the mark hides the
   * attempt that paid it, so that order is this payment's.
   */
  private async withdrawIfOrdered(cartId: string, payment: ConfirmedPayment) {
    if (!(await this.findOrder(cartId))?.paymentId) {
      await this.changeMark(cartId, payment, 'Failure')
    }
  }

  /** Turns the attempt's refund-due mark Success: the payment integration gave the payment back. */
  async markRefunded(cartId: string, payment: ConfirmedPayment) {
    await this.changeMark(cartId, payment, 'Success')
  }

  /** Settles the attempt's refund-due mark: Success once given back, Failure when withdrawn (it paid the order). */
  private async changeMark(
    cartId: string,
    payment: ConfirmedPayment,
    state: 'Success' | 'Failure'
  ) {
    const { attempt } = await this.attemptOf(cartId, payment.id)
    const mark = refundMark(attempt?.obj)
    if (!attempt?.obj || !mark || mark.state !== 'Initial') {
      return
    }
    try {
      await this.serverClientService
        .getClient()
        .payments()
        .withId({ ID: attempt.id })
        .post({
          body: {
            version: attempt.obj.version,
            actions: [
              {
                action: 'changeTransactionState',
                transactionId: mark.id,
                state,
              },
            ],
          },
        })
        .execute()
    } catch (error) {
      throw refusal(error)
    }
  }

  private async findPayment(paymentId: string) {
    const { results } = (
      await this.serverClientService
        .getClient()
        .payments()
        .get({
          queryArgs: {
            where: `interfaceId=${JSON.stringify(paymentId)}`,
            limit: 1,
          },
        })
        .execute()
    ).body
    return results[0] && { id: results[0].id, obj: results[0] }
  }

  async findOrder(cartId: string): Promise<PaidOrder | null> {
    const response = await this.serverClientService
      .getClient()
      .orders()
      // JSON quoting escapes quotes and backslashes in the predicate's string literal
      .get({
        queryArgs: {
          where: `cart(id=${JSON.stringify(cartId)})`,
          limit: 1,
          expand,
        },
      })
      .execute()
    const [order] = response.body.results
    if (!order) {
      return null
    }
    const { paymentInfo } = OrderApiResponseSchema.parse(order)
    // The attempt createOrder recorded as paid before the order
    const paidBy = paymentInfo?.payments?.find(
      ({ obj }) => attemptState(obj) === 'paid'
    )
    return { order: this.toOrder(order), paymentId: paidBy?.obj?.interfaceId }
  }

  async createOrder(
    cartId: string,
    payment: ConfirmedPayment
  ): Promise<OrderResponse | null> {
    const raw = await this.getRawCart(cartId)
    // Ordered by the other caller (the provider's confirmation or the shopper's return) since it looked
    if (raw.cartState === 'Ordered') {
      throw new ConflictException({
        message: 'The cart was already ordered',
        reason: 'alreadyOrdered' satisfies OrderRefusal['reason'],
      })
    }
    const parsed = CartApiResponseSchema.parse(raw)
    const cart = mapCartToResponse(
      parsed,
      this.languageProvider.getCurrentLanguage()
    )
    // Before the total: marking recalculated the cart, so it may have changed
    const attempt = findAttempt(parsed, payment.id)?.obj
    const kept = KeptRefusalReasonSchema.safeParse(
      attempt?.paymentStatus?.interfaceText
    ).data
    if (kept && attemptState(attempt) === 'refundDue') {
      throw new UnprocessableEntityException({
        message: 'The payment was refused before',
        reason: kept,
      })
    }
    if (!isSameAmount(cart.grandTotal, payment.amount)) {
      return null
    }
    try {
      await this.recordPayment(parsed, payment)
      // The version checked: commercetools refuses the order (409) if the cart changed since
      const response = await OrderService.ordersOf(
        this.serverClientService.getClient(),
        raw.store
      )
        .post({
          body: { cart: { typeId: 'cart', id: cartId }, version: raw.version },
          queryArgs: { expand },
        })
        .execute()
      return this.toOrder(response.body)
    } catch (error) {
      const lineItemIds = outOfStockLineIds(error)
      throw lineItemIds
        ? await this.outOfStock(parsed, lineItemIds)
        : refusal(error)
    }
  }

  /** The lines refused for stock, each with its stock now; the neutral refusal when the stock cannot be read. */
  private async outOfStock(cart: CartApiResponse, lineItemIds: string[]) {
    const lines = lineItemIds.map((id) => ({
      lineItemId: id,
      line: cart.lineItems?.find((line) => line.id === id),
    }))
    const skus = [
      ...new Set(lines.flatMap(({ line }) => line?.variant?.sku ?? [])),
    ]
    try {
      const stock =
        skus.length > 0
          ? await fetchStockByKey(this.serverClientService.getClient(), skus)
          : new Map<string, number>()
      return new UnprocessableEntityException(
        orderOutOfStockResponse(
          lines.map(({ lineItemId, line }) => {
            const sku = line?.variant?.sku
            const available = sku
              ? stock.get(toStockKey(sku, line?.supplyChannel?.id))
              : undefined
            // No inventory entry: none can be ordered
            return {
              lineItemId,
              availableQuantity: toMaxQuantity(available ?? 0),
            }
          })
        )
      )
    } catch (error) {
      Logger.warn(
        'Failed to read the stock of lines refused for stock',
        error,
        PaidOrderService.name
      )
      return new UnprocessableEntityException('The cart cannot be ordered')
    }
  }

  /** Records the confirmed payment on its attempt, so the order names the payment that paid it. */
  private async recordPayment(
    cart: CartApiResponse,
    payment: ConfirmedPayment
  ) {
    const attempt = findAttempt(cart, payment.id)
    const state = attemptState(attempt?.obj)
    if (!attempt?.obj || state === 'refundDue') {
      throw new UnprocessableEntityException(
        'No payment of this id to order the cart for'
      )
    }
    if (state === 'started') {
      // Not recorded by this payment's earlier settling, whose order failed
      await this.addTransactions(attempt.id, attempt.obj.version, payment, [
        { type: taken(payment), state: 'Success' },
      ])
    }
  }

  private async addTransactions(
    id: string,
    version: number,
    payment: RefusedPayment,
    transactions: { type: TransactionType; state: TransactionState }[]
  ) {
    await this.serverClientService
      .getClient()
      .payments()
      .withId({ ID: id })
      .post({
        body: {
          version,
          actions: [
            ...transactions.map((transaction) => ({
              action: 'addTransaction' as const,
              transaction: {
                ...transaction,
                amount: {
                  // The amount the provider confirmed
                  centAmount:
                    payment.amount.discountedPriceInCents ??
                    payment.amount.regularPriceInCents,
                  currencyCode: payment.amount.currency,
                },
                // The attempt's own provider id: what attemptState reads the shop's mark by
                interactionId: payment.id,
              },
            })),
            ...(payment.refused
              ? [
                  {
                    action: 'setStatusInterfaceText' as const,
                    interfaceText: payment.refused,
                  },
                ]
              : []),
          ],
        },
      })
      .execute()
  }
}

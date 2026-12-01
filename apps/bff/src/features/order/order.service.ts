import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common'
import { Services } from '../../data-source/ports.module'
import { CartIdService } from '../cart-id/cart-id.service'
import { SessionService } from '../../common/session/session.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import type {
  CreateOrderRequest,
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import { DEFAULT_ORDER_PAGE_SIZE } from '@core/contracts/order/order'

@Injectable()
export class OrderService {
  constructor(
    private readonly services: Services,
    private readonly cartIdService: CartIdService,
    private readonly tokenProvider: TokenProvider,
    private readonly session: SessionService
  ) {}

  async createOrder(request: CreateOrderRequest): Promise<OrderResponse> {
    // Only the caller's own cart can be ordered; same 404 as an unknown cart
    if ((await this.ownCartId()) !== request.cartId) {
      throw new NotFoundException(`Cart not found: ${request.cartId}`)
    }

    const { orderService } = this.services

    try {
      const order = await orderService.createOrder(request)
      await this.cartBecameOrder(order.id)
      return order
    } catch (error) {
      // the cart was already converted to an order: its id is stale
      if (error instanceof ConflictException) {
        await this.clearOwnCartId()
      }
      throw error
    }
  }

  private async isLoggedIn(): Promise<boolean> {
    return (await this.tokenProvider.getAuthStatus()) === true
  }

  private async clearOwnCartId(): Promise<void> {
    if (await this.isLoggedIn()) {
      await this.cartIdService.deleteLoggedInCartId()
    } else {
      await this.cartIdService.deleteGuestCartId()
    }
  }

  /**
   * The ordered cart is immutable: its cookie is cleared so there is no active cart, and a guest may read this
   * order (its confirmation page), and no other.
   */
  private async cartBecameOrder(orderId: string): Promise<void> {
    await this.clearOwnCartId()
    if (!(await this.isLoggedIn())) {
      await this.session.setGuestOrder(orderId)
    }
  }

  /**
   * The order already made from `cartId` that this shopper may read (a Retry after a lost answer, or a reload):
   * commerce is the record, not a cookie of an answer that may never have arrived. A guest only for the cart this
   * browser still holds or the order it placed.
   */
  async placedOrderOf(cartId: string): Promise<OrderResponse | undefined> {
    const isLoggedIn = await this.isLoggedIn()
    const holdsCart = (await this.ownCartId()) === cartId
    const guestOrder = isLoggedIn ? undefined : await this.session.guestOrder()
    if (!isLoggedIn && !holdsCart && guestOrder === undefined) {
      return undefined
    }
    const order = await this.services.orderService.findOrderByCart(cartId)
    if (!order || (!isLoggedIn && !holdsCart && order.id !== guestOrder)) {
      return undefined
    }
    if (holdsCart) {
      await this.cartBecameOrder(order.id)
    }
    return order
  }

  /** The shopper's own cart id (the sealed cookie), the cart a payment must have been started for. */
  async ownCartId(): Promise<string | undefined> {
    return (await this.isLoggedIn())
      ? await this.cartIdService.getLoggedInCartId()
      : await this.cartIdService.getGuestCartId()
  }

  /**
   * One order. A guest's is checked against the guest order cookie before the port is asked, so a platform that
   * keeps guest orders together (the mock) never hands one guest another's.
   */
  async getOrder(orderId: string): Promise<OrderResponse> {
    if (
      !(await this.isLoggedIn()) &&
      (await this.session.guestOrder()) !== orderId
    ) {
      throw new NotFoundException('Order not found')
    }
    const { orderService } = this.services
    return await orderService.getOrder(orderId)
  }

  /** The account's order list (the commerce port returns only this shopper's orders). */
  async getOrders(request?: GetOrdersRequest): Promise<OrdersResponse> {
    return await this.services.orderService.getOrders({
      offset: request?.offset ?? 0,
      limit: request?.limit ?? DEFAULT_ORDER_PAGE_SIZE,
    })
  }
}

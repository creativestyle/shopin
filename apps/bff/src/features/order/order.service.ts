import { Injectable } from '@nestjs/common'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { CartIdService } from '../cart-id/cart-id.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'

@Injectable()
export class OrderService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly cartIdService: CartIdService,
    private readonly tokenProvider: TokenProvider
  ) {}

  /** The cart became an order: the cookie no longer names an active cart (the cart itself is left as it is). */
  async forgetOwnCart(): Promise<void> {
    const isLoggedIn = (await this.tokenProvider.getAuthStatus()) === true
    if (isLoggedIn) {
      await this.cartIdService.deleteLoggedInCartId()
    } else {
      await this.cartIdService.deleteGuestCartId()
    }
  }

  /** The caller's cart, from their cookie: the only cart they may order or pay for. */
  async getOwnCartId(): Promise<string | undefined> {
    const isLoggedIn = (await this.tokenProvider.getAuthStatus()) === true
    return isLoggedIn
      ? await this.cartIdService.getLoggedInCartId()
      : await this.cartIdService.getGuestCartId()
  }

  async getOrder(orderId: string): Promise<OrderResponse> {
    const { orderService } = this.dataSourceFactory.getServices()
    return await orderService.getOrder(orderId)
  }

  async getOrders(request?: GetOrdersRequest): Promise<OrdersResponse> {
    const { orderService } = this.dataSourceFactory.getServices()
    return await orderService.getOrders(request)
  }
}

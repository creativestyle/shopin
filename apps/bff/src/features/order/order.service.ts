import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { CartIdService } from '../cart-id/cart-id.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import { RETURNS_SETTINGS } from '../../shop/returns-settings'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import type {
  CreateReturnRequest,
  ReturnsSettings,
} from '@core/contracts/order/return'
import { checkReturn, returnOptions } from './return-rule'

@Injectable()
export class OrderService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly cartIdService: CartIdService,
    private readonly tokenProvider: TokenProvider,
    @Inject(RETURNS_SETTINGS)
    private readonly returnsSettings: ReturnsSettings | undefined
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
    return this.withReturnOptions(await orderService.getOrder(orderId))
  }

  async getOrders(request?: GetOrdersRequest): Promise<OrdersResponse> {
    const { orderService } = this.dataSourceFactory.getServices()
    return await orderService.getOrders(request)
  }

  /** Checks the return against the rule, then records it; checks once more when the order changed in between. */
  async createReturn(
    orderId: string,
    request: CreateReturnRequest
  ): Promise<OrderResponse> {
    const settings = this.returnsSettings
    if (!settings) {
      throw new NotFoundException('Returns are off')
    }
    if ((await this.tokenProvider.getAuthStatus()) !== true) {
      throw new UnauthorizedException()
    }
    const { orderService } = this.dataSourceFactory.getServices()
    for (let attempt = 1; ; attempt++) {
      // The customer's own order only: another's is a 404
      const order = await orderService.getOrder(orderId)
      const refusal = checkReturn(
        order,
        request,
        settings.windowDays,
        new Date()
      )
      if (refusal) {
        throw new BadRequestException({
          message: 'The return was refused',
          code: refusal,
        })
      }
      // A currency the settings give no cost for
      if (!returnOptions(order, settings, new Date())) {
        throw new NotFoundException('Returns are not offered for this order')
      }
      if (order.version === undefined) {
        throw new Error(`Order ${orderId} has no version to write against`)
      }
      try {
        return this.withReturnOptions(
          await orderService.createReturn(orderId, order.version, request)
        )
      } catch (error) {
        if (error instanceof ConflictException && attempt === 1) {
          continue
        }
        throw error
      }
    }
  }

  private withReturnOptions(order: OrderResponse): OrderResponse {
    const options = returnOptions(order, this.returnsSettings, new Date())
    return options ? { ...order, returnOptions: options } : order
  }
}

import {
  ConflictException,
  Injectable,
  Inject,
  NotFoundException,
  Scope,
} from '@nestjs/common'
import { ServerClientService } from '@integrations/commercetools-core'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import type { CreateReturnRequest } from '@core/contracts/order/return'
import { DEFAULT_ORDER_PAGE_SIZE } from '@core/contracts/order/order'
import {
  OrderResponseSchema,
  OrdersResponseSchema,
} from '@core/contracts/order/order'
import { UserClientService } from '../client/user-client.service'
import { mapOrderToResponse, mapOrdersToResponse } from '../mappers/order'
import {
  OrderApiResponseSchema,
  OrdersListApiResponseSchema,
} from '../schemas/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'

@Injectable({ scope: Scope.REQUEST })
export class OrderService {
  static readonly ORDER_EXPAND = [
    'lineItems[*].product',
    'lineItems[*].variant',
    'lineItems[*].product.productType',
    'paymentInfo.payments[*]',
  ] satisfies string[]

  // Order detail resolves the shipping method for its deliveryTime custom field
  private static readonly ORDER_DETAIL_EXPAND = [
    ...OrderService.ORDER_EXPAND,
    'shippingInfo.shippingMethod',
  ] satisfies string[]

  // Minimal expansion for list view - just need first item image
  private static readonly ORDER_LIST_EXPAND = [
    'lineItems[*].variant',
    'shippingInfo.shippingMethod',
  ] satisfies string[]

  // Default pagination limit for order list
  private static readonly ORDER_LIST_DEFAULT_LIMIT = DEFAULT_ORDER_PAGE_SIZE

  constructor(
    private readonly userClientService: UserClientService,
    private readonly serverClientService: ServerClientService,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  private getCurrentLanguage(): string {
    return this.languageProvider.getCurrentLanguage()
  }

  private async getClient() {
    return this.userClientService.getClient()
  }

  private processOrderResponse(
    responseBody: unknown,
    currentLanguage: string
  ): OrderResponse {
    const validatedOrder = OrderApiResponseSchema.parse(responseBody)
    const mappedOrder = mapOrderToResponse(validatedOrder, currentLanguage)
    return OrderResponseSchema.parse(mappedOrder)
  }

  async getOrder(orderId: string): Promise<OrderResponse> {
    const currentLanguage = this.getCurrentLanguage()
    const client = await this.getClient()

    try {
      const orderResponse = await client
        .me()
        .orders()
        .withId({ ID: orderId })
        .get({
          queryArgs: {
            expand: OrderService.ORDER_DETAIL_EXPAND,
          },
        })
        .execute()

      return this.processOrderResponse(orderResponse.body, currentLanguage)
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Order not found: ${orderId}`)
      }
      throw error
    }
  }

  /** Read as the customer's (another's is a 404), then written with project rights: /me/orders has no update. */
  async createReturn(
    orderId: string,
    version: number,
    request: CreateReturnRequest
  ): Promise<OrderResponse> {
    await this.getOrder(orderId)
    try {
      const response = await this.serverClientService
        .getClient()
        .orders()
        .withId({ ID: orderId })
        .post({
          body: {
            // The version the BFF checked: commercetools refuses (409) an order changed since
            version,
            actions: [
              {
                action: 'addReturnInfo',
                returnDate: new Date().toISOString(),
                items: request.items.map((item) => ({
                  lineItemId: item.lineItemId,
                  quantity: item.quantity,
                  comment: request.reason,
                  shipmentState: 'Advised' as const,
                })),
              },
            ],
          },
          queryArgs: { expand: OrderService.ORDER_DETAIL_EXPAND },
        })
        .execute()
      return this.processOrderResponse(response.body, this.getCurrentLanguage())
    } catch (error) {
      if (hasStatusCode(error) && error.statusCode === 409) {
        throw new ConflictException('The order changed')
      }
      throw error
    }
  }

  async getOrders(request?: GetOrdersRequest): Promise<OrdersResponse> {
    const currentLanguage = this.getCurrentLanguage()
    const client = await this.getClient()

    const limit = request?.limit ?? OrderService.ORDER_LIST_DEFAULT_LIMIT
    const offset = request?.offset ?? 0

    const ordersResponse = await client
      .me()
      .orders()
      .get({
        queryArgs: {
          expand: OrderService.ORDER_LIST_EXPAND,
          sort: ['createdAt desc'],
          limit,
          offset,
        },
      })
      .execute()

    const validatedResponse = OrdersListApiResponseSchema.parse(
      ordersResponse.body
    )
    const mappedOrders = mapOrdersToResponse(
      validatedResponse,
      currentLanguage,
      {
        total: validatedResponse.total,
        offset: validatedResponse.offset,
        limit: validatedResponse.limit,
      }
    )
    return OrdersResponseSchema.parse(mappedOrders)
  }
}

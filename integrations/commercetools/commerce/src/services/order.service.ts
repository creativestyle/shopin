import {
  ConflictException,
  Injectable,
  Inject,
  NotFoundException,
  Scope,
} from '@nestjs/common'
import {
  ServerClientService,
  type Client,
} from '@integrations/commercetools-core'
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
import {
  mapOrderToResponse,
  mapOrdersToResponse,
  ordersWhere,
} from '../mappers/order'
import { DISCOUNT_EXPAND } from '../schemas/cart'
import {
  OrderApiResponseSchema,
  OrdersListApiResponseSchema,
} from '../schemas/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'

@Injectable({ scope: Scope.REQUEST })
export class OrderService {
  static readonly ORDER_EXPAND = [
    'lineItems[*].variant',
    'paymentInfo.payments[*]',
    ...DISCOUNT_EXPAND,
  ] satisfies string[]

  // Order detail resolves the shipping method for its deliveryTime custom field, and the applied codes' text
  private static readonly ORDER_DETAIL_EXPAND = [
    ...OrderService.ORDER_EXPAND,
    'shippingInfo.shippingMethod',
    'shipping[*].shippingInfo.shippingMethod',
    'discountCodes[*].discountCode',
  ] satisfies string[]

  // Minimal expansion for list view - just need first item image
  private static readonly ORDER_LIST_EXPAND = [
    'lineItems[*].variant',
    'shippingInfo.shippingMethod',
    'shipping[*].shippingInfo.shippingMethod',
  ] satisfies string[]

  // Default pagination limit for order list
  private static readonly ORDER_LIST_DEFAULT_LIMIT = DEFAULT_ORDER_PAGE_SIZE
  // commercetools queries take no offset above this
  private static readonly ORDER_LIST_MAX_OFFSET = 10_000

  /** The orders API of the cart's or order's own Store, whatever the language; the project's for one without a Store. */
  static ordersOf(client: Client, store?: { key: string }) {
    return store
      ? client.inStoreKeyWithStoreKeyValue({ storeKey: store.key }).orders()
      : client.orders()
  }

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
    return this.processOrderResponse(
      await this.readOrder(orderId),
      this.getCurrentLanguage()
    )
  }

  /** The customer's order in any Store, so the history opens those of every language and those without a Store. */
  private async readOrder(orderId: string) {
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

      return orderResponse.body
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Order not found: ${orderId}`)
      }
      throw error
    }
  }

  /** Read as the customer's (another's is a 404), then written with project rights in its own Store: /me/orders has no update. */
  async createReturn(
    orderId: string,
    version: number,
    request: CreateReturnRequest
  ): Promise<OrderResponse> {
    const { store } = await this.readOrder(orderId)
    try {
      const response = await OrderService.ordersOf(
        this.serverClientService.getClient(),
        store
      )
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
    const limit = request?.limit ?? OrderService.ORDER_LIST_DEFAULT_LIMIT
    const offset = request?.offset ?? 0
    const where = ordersWhere(request)
    if (where === null) {
      return { orders: [], total: 0, offset, limit }
    }

    const currentLanguage = this.getCurrentLanguage()
    const client = await this.getClient()

    // The total reported is only what pages can reach, so the last page starts at an offset commercetools takes
    const reachable =
      (Math.floor(OrderService.ORDER_LIST_MAX_OFFSET / limit) + 1) * limit
    // Past the reachable range, an empty page with that total, as past the end, so the list moves to its last page
    if (offset > OrderService.ORDER_LIST_MAX_OFFSET) {
      const { body } = await client
        .me()
        .orders()
        .get({ queryArgs: { limit: 1, ...(where && { where }) } })
        .execute()
      const { total } = OrdersListApiResponseSchema.pick({ total: true }).parse(
        body
      )
      return { orders: [], total: Math.min(total, reachable), offset, limit }
    }

    const ordersResponse = await client
      .me()
      .orders()
      .get({
        queryArgs: {
          expand: OrderService.ORDER_LIST_EXPAND,
          sort: ['createdAt desc'],
          limit,
          offset,
          ...(where && { where }),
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
        total: Math.min(validatedResponse.total, reachable),
        offset: validatedResponse.offset,
        limit: validatedResponse.limit,
      }
    )
    return OrdersResponseSchema.parse(mappedOrders)
  }
}

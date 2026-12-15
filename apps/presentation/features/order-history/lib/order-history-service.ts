import type {
  OrdersResponse,
  OrderResponse,
  GetOrdersRequest,
  ReorderResponse,
} from '@core/contracts/order/order'
import {
  DEFAULT_ORDER_PAGE_SIZE,
  ReorderResponseSchema,
} from '@core/contracts/order/order'
import {
  RETURN_ERROR_CODES,
  type CreateReturnRequest,
  type ReturnErrorCode,
} from '@core/contracts/order/return'
import { BaseService } from '@/lib/bff/services/base-service'
import { parseErrorCode } from '@/lib/bff/utils/error-response'
import { ReturnRefusedError } from './return-refused-error'

const isReturnErrorCode = (code: unknown): code is ReturnErrorCode =>
  RETURN_ERROR_CODES.includes(code as ReturnErrorCode)

/**
 * Service for order history BFF operations.
 */
export class OrderHistoryService extends BaseService {
  /**
   * Get customer's order history with pagination and filters
   * Returns empty orders array if not authenticated
   */
  async getOrders(params?: GetOrdersRequest): Promise<OrdersResponse> {
    const searchParams = new URLSearchParams()
    if (params?.limit !== undefined) {
      searchParams.set('limit', params.limit.toString())
    }
    if (params?.offset !== undefined) {
      searchParams.set('offset', params.offset.toString())
    }
    if (params?.orderNumber) {
      searchParams.set('orderNumber', params.orderNumber)
    }
    if (params?.status) {
      searchParams.set('status', params.status)
    }
    if (params?.withReturns) {
      searchParams.set('withReturns', 'true')
    }
    const query = searchParams.toString()
    const url = query ? `/order?${query}` : '/order'

    return await this.get<OrdersResponse>(url, {
      onError: (res) => {
        if (res.status === 401 || res.status === 403) {
          return {
            orders: [],
            total: 0,
            offset: 0,
            limit: DEFAULT_ORDER_PAGE_SIZE,
          }
        }
        throw new Error(
          `Failed to fetch orders: ${res.status} ${res.statusText}`
        )
      },
    })
  }

  /**
   * Request a return of items of a delivered order; answers the order with them as requested.
   * Throws ReturnRefusedError when the BFF refuses the items, so the form can say why.
   */
  async createReturn(
    orderId: string,
    request: CreateReturnRequest
  ): Promise<OrderResponse> {
    return await this.post<OrderResponse>(
      `/order/${encodeURIComponent(orderId)}/returns`,
      request,
      {
        onError: async (res) => {
          const code = await parseErrorCode(res)
          if (res.status === 400 && isReturnErrorCode(code)) {
            throw new ReturnRefusedError(code)
          }
        },
      }
    )
  }

  /**
   * Get order by ID
   */
  async getOrder(orderId: string): Promise<OrderResponse | null> {
    return await this.get<OrderResponse | null>(`/order/${orderId}`, {
      allowEmpty: true,
      onError: (res) => {
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          return null
        }
        throw new Error(
          `Failed to fetch order: ${res.status} ${res.statusText}`
        )
      },
    })
  }

  /**
   * Add an order's still-sold lines to the active cart
   */
  async reorder(orderId: string): Promise<ReorderResponse> {
    const data = await this.post<ReorderResponse>(`/order/${orderId}/reorder`)
    return ReorderResponseSchema.parse(data)
  }
}

import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseInterceptors,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiUnauthorizedResponse,
  ApiQuery,
} from '@nestjs/swagger'
import { OrderService } from './order.service'
import { ReorderService } from './reorder.service'
import {
  GetOrdersRequestSchema,
  OrderResponseSchema,
  OrderStateSchema,
  OrdersResponseSchema,
  ReorderResponseSchema,
} from '@core/contracts/order/order'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
  ReorderResponse,
} from '@core/contracts/order/order'
import {
  CreateReturnRequestSchema,
  RETURN_ERROR_CODES,
  type CreateReturnRequest,
} from '@core/contracts/order/return'
import { PathIdSchema } from '@core/contracts/core/path-params'
import { z } from 'zod'
import { ZodBody, ZodParam, ZodQuery } from '../../common/validation'
import { CartTokenRefreshInterceptor } from '../cart/cart-token-refresh.interceptor'
import { UseCsrfGuard } from '../csrf/csrf.decorator'

const { limit, offset } = GetOrdersRequestSchema.shape

const GetOrdersQuerySchema = GetOrdersRequestSchema.extend({
  limit: z.coerce.number().pipe(limit.unwrap()).optional(),
  offset: z.coerce.number().pipe(offset.unwrap()).optional(),
  withReturns: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
})

@Controller('order')
@ApiTags('order')
@UseInterceptors(CartTokenRefreshInterceptor)
export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly reorderService: ReorderService
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiQuery({ name: 'orderNumber', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: OrderStateSchema.options })
  @ApiQuery({ name: 'withReturns', required: false, type: Boolean })
  @ApiOkResponse({
    description: 'Orders retrieved successfully',
  })
  @ApiBadRequestResponse({
    description: 'Unknown status or invalid order number',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getOrders(
    @ZodQuery(GetOrdersQuerySchema) query: GetOrdersRequest
  ): Promise<OrdersResponse> {
    const orders = await this.orderService.getOrders(query)
    return OrdersResponseSchema.parse(orders)
  }

  @Get(':orderId')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Order retrieved successfully',
  })
  @ApiNotFoundResponse({
    description: 'Order not found',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getOrder(
    @ZodParam(PathIdSchema, 'orderId') orderId: string
  ): Promise<OrderResponse> {
    const order = await this.orderService.getOrder(orderId)
    return OrderResponseSchema.parse(order)
  }

  @Post(':orderId/returns')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    description: 'The order, with the items returned as requested',
  })
  @ApiBadRequestResponse({
    description: `Invalid body, or the return was refused (code: ${RETURN_ERROR_CODES.join(', ')})`,
  })
  @ApiUnauthorizedResponse({ description: 'Not signed in' })
  @ApiNotFoundResponse({
    description: "Returns are off, or no such order of the customer's",
  })
  @ApiConflictResponse({
    description:
      'The order changed again while the return was checked; try again',
  })
  async createReturn(
    @ZodParam(PathIdSchema, 'orderId') orderId: string,
    @ZodBody(CreateReturnRequestSchema) request: CreateReturnRequest
  ): Promise<OrderResponse> {
    const order = await this.orderService.createReturn(orderId, request)
    return OrderResponseSchema.parse(order)
  }

  @Post(':orderId/reorder')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({
    description:
      "The order's still-sold lines added to the active cart; the cart and the lines left out (not sold or out of stock)",
  })
  @ApiNotFoundResponse({
    description: 'Order not found',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async reorder(
    @ZodParam(PathIdSchema, 'orderId') orderId: string
  ): Promise<ReorderResponse> {
    return ReorderResponseSchema.parse(
      await this.reorderService.reorder(orderId)
    )
  }
}

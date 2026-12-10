import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  Param,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiQuery,
} from '@nestjs/swagger'
import { OrderService } from './order.service'
import {
  GetOrdersRequestSchema,
  OrderResponseSchema,
  OrderStateSchema,
  OrdersResponseSchema,
} from '@core/contracts/order/order'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import { z } from 'zod'
import { ZodQuery } from '../../common/validation'
import { CartTokenRefreshInterceptor } from '../cart/cart-token-refresh.interceptor'

const GetOrdersQuerySchema = GetOrdersRequestSchema.extend({
  limit: z.coerce.number().int().positive().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
})

@Controller('order')
@ApiTags('order')
@UseInterceptors(CartTokenRefreshInterceptor)
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiQuery({ name: 'orderNumber', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: OrderStateSchema.options })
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
  async getOrder(@Param('orderId') orderId: string): Promise<OrderResponse> {
    const order = await this.orderService.getOrder(orderId)
    return OrderResponseSchema.parse(order)
  }
}

import {
  Controller,
  Get,
  Post,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  Param,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger'
import { OrderService } from './order.service'
import { ReorderService } from './reorder.service'
import {
  OrderResponseSchema,
  OrdersResponseSchema,
  ReorderResponseSchema,
} from '@core/contracts/order/order'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
  ReorderResponse,
} from '@core/contracts/order/order'
import { z } from 'zod'
import { ZodQuery } from '../../common/validation'
import { CartTokenRefreshInterceptor } from '../cart/cart-token-refresh.interceptor'
import { UseCsrfGuard } from '../csrf/csrf.decorator'

const GetOrdersQuerySchema = z.object({
  limit: z.coerce.number().int().positive().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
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
  @ApiOkResponse({
    description: 'Orders retrieved successfully',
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
  async reorder(@Param('orderId') orderId: string): Promise<ReorderResponse> {
    return ReorderResponseSchema.parse(
      await this.reorderService.reorder(orderId)
    )
  }
}

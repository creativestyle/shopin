import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseInterceptors,
  Param,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger'
import { OrderService } from './order.service'
import {
  OrderResponseSchema,
  OrdersResponseSchema,
} from '@core/contracts/order/order'
import type {
  GetOrdersRequest,
  OrderResponse,
  OrdersResponse,
} from '@core/contracts/order/order'
import {
  CreateReturnRequestSchema,
  RETURN_ERROR_CODES,
  type CreateReturnRequest,
} from '@core/contracts/order/return'
import { z } from 'zod'
import { ZodBody, ZodQuery } from '../../common/validation'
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
  constructor(private readonly orderService: OrderService) {}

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
  async createReturn(
    @Param('orderId') orderId: string,
    @ZodBody(CreateReturnRequestSchema) request: CreateReturnRequest
  ): Promise<OrderResponse> {
    const order = await this.orderService.createReturn(orderId, request)
    return OrderResponseSchema.parse(order)
  }
}

import {
  Controller,
  Get,
  Header,
  Post,
  Put,
  HttpCode,
  HttpStatus,
  ServiceUnavailableException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiInternalServerErrorResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger'
import { SecureRateLimit } from '../../common/throttler/secure-rate-limit.decorator'
import { PaymentService } from './payment.service'
import {
  PaymentMethodsResponseSchema,
  SetPaymentMethodRequestSchema,
  PaymentReturnRequestSchema,
  PaymentReturnResponseSchema,
  PaymentNotifyRequestSchema,
} from '@core/contracts/cart/payment-method'
import type {
  PaymentMethodsResponse,
  SetPaymentMethodRequest,
  PaymentReturnRequest,
  PaymentReturnResponse,
  PaymentNotifyRequest,
} from '@core/contracts/cart/payment-method'
import { CartResponseSchema } from '@core/contracts/cart/cart'
import type { CartResponse } from '@core/contracts/cart/cart'
import { ZodBody } from '../../common/validation'
import { CartTokenRefreshInterceptor } from '../cart/cart-token-refresh.interceptor'
import { UseCsrfGuard } from '../csrf/csrf.decorator'
import { MaintenanceGuard } from '../../common/maintenance/maintenance.guard'

@Controller('payment')
@ApiTags('payment')
@UseInterceptors(CartTokenRefreshInterceptor)
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  // It can set the cart's version cookie: no shared cache may keep it
  @Get('methods')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Payment methods retrieved successfully',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async getPaymentMethods(): Promise<PaymentMethodsResponse> {
    return PaymentMethodsResponseSchema.parse(
      await this.paymentService.getPaymentMethods()
    )
  }

  @Put('method')
  @SecureRateLimit()
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Payment method set successfully',
  })
  @ApiBadRequestResponse({
    description:
      'Invalid request data, or a payment method that is not offered',
  })
  @ApiConflictResponse({
    description: 'The cart payment is already processed and cannot be replaced',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async setPaymentMethod(
    @ZodBody(SetPaymentMethodRequestSchema) request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const cart = await this.paymentService.setPaymentMethod(request)
    return CartResponseSchema.strip().parse(cart)
  }

  @Post('initiate')
  @SecureRateLimit()
  @UseCsrfGuard()
  // Return and notify stay open: a payment started before maintenance still ends as an order or a refund due
  @UseGuards(MaintenanceGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({
    description: 'Payment link generated successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request data',
  })
  @ApiResponse({
    status: HttpStatus.LOCKED,
    description: 'An earlier payment of the cart may still pay',
  })
  @ApiServiceUnavailableResponse({
    description: 'The shop is in maintenance: no payment starts',
  })
  @ApiInternalServerErrorResponse({
    description: 'Internal server error',
  })
  async initiatePayment(): Promise<{ paymentLink: string }> {
    return await this.paymentService.initiatePayment()
  }

  @Post('return')
  @UseCsrfGuard()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description:
      'The payment as the payment integration has it; paid creates the order of the caller’s own cart',
  })
  async returnPayment(
    @ZodBody(PaymentReturnRequestSchema) request: PaymentReturnRequest
  ): Promise<PaymentReturnResponse> {
    return PaymentReturnResponseSchema.parse(
      await this.paymentService.returnPayment(request.paymentId, request.params)
    )
  }
}

/** The provider's notification: no session and no CSRF token, so it reads only the payment id and asks the
 * payment integration for the rest. Return and notify keep the default rate limit: a pending return polls. A payment
 * not ordered and not yet given back answers 503, so the provider delivers the notification again. */
@Controller('payment')
@ApiTags('payment')
export class PaymentNotifyController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post('notify')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Notification handled' })
  @ApiServiceUnavailableResponse({
    description:
      'The payment is not ordered and not given back yet: send it again',
  })
  async notify(
    @ZodBody(PaymentNotifyRequestSchema) request: PaymentNotifyRequest
  ): Promise<void> {
    const { givenBack } = await this.paymentService.settle(request.paymentId)
    if (givenBack === false) {
      throw new ServiceUnavailableException('The payment is not given back yet')
    }
  }
}

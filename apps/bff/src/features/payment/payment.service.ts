import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { CartService } from '../cart/cart.service'
import { CartIdService } from '../cart-id/cart-id.service'
import { TokenProvider } from '../../common/token-management/token-provider'
import { DEMO_PAYMENT_INTERFACE } from '@core/contracts/cart/payment-method'
import type {
  PaymentMethodsResponse,
  SetPaymentMethodRequest,
} from '@core/contracts/cart/payment-method'
import type { CartResponse } from '@core/contracts/cart/cart'

/** The payment integration whose page the demo authorization stands in for. */
const DEMO_PSP = 'mock'

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly cartService: CartService,
    private readonly cartIdService: CartIdService,
    private readonly tokenProvider: TokenProvider
  ) {}

  async getPaymentMethods(): Promise<PaymentMethodsResponse> {
    const cart = await this.cartService.getCart({ withInventory: false })
    const paymentService = this.dataSourceFactory.getServices().paymentService
    return await paymentService.getPaymentMethods(cart?.id)
  }

  async setPaymentMethod(
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    // Data source re-reads the cart via me(), which checks ownership
    const cartId = await this.cartService.getOrCreateCartId()
    const { cartPaymentService, paymentService } =
      this.dataSourceFactory.getServices()
    const { paymentMethods } = await paymentService.getPaymentMethods(cartId)
    if (
      !paymentMethods.some(
        ({ id, paymentInterface }) =>
          id === request.paymentMethodId &&
          paymentInterface === request.paymentInterface
      )
    ) {
      throw new BadRequestException('Payment method is not offered')
    }
    return await cartPaymentService.setPaymentMethod(cartId, request)
  }

  async initiatePayment(cartId: string): Promise<{ paymentLink: string }> {
    // Verify and update payment amounts before redirecting to payment provider
    // This ensures payment amounts match cart total before user is redirected
    const cartPaymentService =
      this.dataSourceFactory.getServices().cartPaymentService
    await cartPaymentService.verifyAndUpdatePaymentAmounts(cartId)

    // Generate payment link after verification
    const { paymentService } = this.dataSourceFactory.getServices()
    return await paymentService.getPaymentLink(cartId)
  }

  /** The demo provider's "Pay Now": authorizes the caller's own demo payment. */
  async authorizeDemoPayment(cartId: string): Promise<void> {
    if (
      this.dataSourceFactory.getCapabilities().integrations.psp !== DEMO_PSP
    ) {
      throw new NotFoundException('No demo payment provider')
    }
    // Same 404 as an unknown cart
    if ((await this.getOwnCartId()) !== cartId) {
      throw new NotFoundException(`Cart not found: ${cartId}`)
    }

    const { cartPaymentService } = this.dataSourceFactory.getServices()
    await cartPaymentService.recordPaymentAuthorization(
      cartId,
      DEMO_PAYMENT_INTERFACE
    )
  }

  private async getOwnCartId(): Promise<string | undefined> {
    const isLoggedIn = (await this.tokenProvider.getAuthStatus()) === true
    return isLoggedIn
      ? await this.cartIdService.getLoggedInCartId()
      : await this.cartIdService.getGuestCartId()
  }
}

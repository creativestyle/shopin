import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Inject,
  NotFoundException,
  Scope,
  forwardRef,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import {
  DEMO_PAYMENT_PROVIDER,
  SetPaymentMethodRequestSchema,
} from '@core/contracts/cart/payment-method'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { ServerClientService } from '@integrations/commercetools-core'
import { hasStatusCode } from '../helpers/has-status-code'
import { UserClientService } from '../client/user-client.service'
import type { CartUpdateAction } from '../schemas/cart-update-action'
import { CartApiResponseSchema, type CartApiResponse } from '../schemas/cart'
import { mapCartToResponse } from '../mappers/cart'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { CartService } from './cart.service'

type Payment = NonNullable<
  NonNullable<CartApiResponse['paymentInfo']>['payments']
>[number]

@Injectable({ scope: Scope.REQUEST })
export class CartPaymentService {
  constructor(
    private readonly userClientService: UserClientService,
    @Inject(forwardRef(() => CartService))
    private readonly cartService: CartService,
    @Inject(LANGUAGE_TOKEN)
    private readonly languageProvider: LanguageProvider,
    private readonly serverClientService: ServerClientService
  ) {}

  private async getClient() {
    return this.userClientService.getClient()
  }

  /** The cart with its payment expanded: the platform's payment, and the cart as the shop sees it. */
  private async getCartWithPayment(cartId: string): Promise<{
    cart: CartResponse
    payment: Payment | undefined
    version: number
  }> {
    const client = await this.getClient()
    try {
      const response = await client
        .me()
        .carts()
        .withId({ ID: cartId })
        .get({ queryArgs: { expand: ['paymentInfo.payments[*]'] } })
        .execute()
      const raw = CartApiResponseSchema.parse(response.body)
      return {
        cart: mapCartToResponse(
          raw,
          this.languageProvider.getCurrentLanguage()
        ),
        payment: raw.paymentInfo?.payments?.[0],
        version: raw.version,
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
  }

  /**
   * Checks if payment has transactions in Success state
   * Success transactions indicate the payment has been successfully processed and cannot be changed
   * Failed payments can be retried or changed
   */
  private hasSuccessTransactions(payment: Payment): boolean {
    return (
      payment.obj?.transactions?.some(
        (transaction) => transaction.state === 'Success'
      ) ?? false
    )
  }

  private hasSuccessCharge(payment: Payment): boolean {
    return (
      payment.obj?.transactions?.some(
        ({ type, state }) => type === 'Charge' && state === 'Success'
      ) ?? false
    )
  }

  /** Only the demo can drop an authorization: a real provider must release its hold first. */
  private isReplaceable(payment: Payment): boolean {
    return (
      payment.obj?.paymentMethodInfo?.paymentInterface ===
        DEMO_PAYMENT_PROVIDER && !this.hasSuccessCharge(payment)
    )
  }

  /** A successful, uncancelled Authorization or Charge that covers the cart total. */
  private isAuthorized(cart: CartResponse, payment: Payment | undefined) {
    const succeeded = (payment?.obj?.transactions ?? []).filter(
      ({ state }) => state === 'Success'
    )
    if (succeeded.some(({ type }) => type === 'CancelAuthorization')) {
      return false
    }
    return succeeded.some(
      ({ type, amount }) =>
        (type === 'Authorization' || type === 'Charge') &&
        amount.currencyCode === cart.currency &&
        amount.centAmount >= cart.grandTotal.regularPriceInCents
    )
  }

  /** The cart's version, once its payment holds an authorization that covers the total; 402 otherwise. */
  async getAuthorizedCartVersion(cartId: string): Promise<number> {
    const { cart, payment, version } = await this.getCartWithPayment(cartId)
    if (!this.isAuthorized(cart, payment)) {
      throw new HttpException(
        'Cart payment is not authorized',
        HttpStatus.PAYMENT_REQUIRED
      )
    }
    return version
  }

  /**
   * Updates payment amount to match cart total
   */
  private async updatePaymentAmount(
    paymentId: string,
    paymentVersion: number,
    cartTotal: number,
    currencyCode: string
  ): Promise<void> {
    const client = await this.getClient()
    await client
      .me()
      .payments()
      .withId({ ID: paymentId })
      .post({
        body: {
          version: paymentVersion,
          actions: [
            {
              action: 'changeAmountPlanned',
              amount: {
                centAmount: cartTotal,
                currencyCode,
              },
            },
          ],
        },
      })
      .execute()
  }

  /**
   * Creates a Payment resource in commercetools
   */
  private async createPayment(
    amountCentAmount: number,
    currencyCode: string,
    paymentMethodId: string,
    paymentInterface: string,
    paymentMethodName: string,
    localizedName?: Record<string, string>
  ): Promise<string> {
    const client = await this.getClient()
    const currentLanguage = this.languageProvider.getCurrentLanguage()

    // Use localized name if provided, otherwise use paymentMethodName for current language
    const name: Record<string, string> = localizedName
      ? { ...localizedName }
      : { [currentLanguage]: paymentMethodName }

    const response = await client
      .me()
      .payments()
      .post({
        body: {
          amountPlanned: {
            centAmount: amountCentAmount,
            currencyCode,
          },
          paymentMethodInfo: {
            method: paymentMethodId,
            paymentInterface,
            name,
          },
        },
      })
      .execute()

    return response.body.id
  }

  async recordPaymentAuthorization(
    cartId: string,
    provider: string
  ): Promise<void> {
    // Authorizes the current cart total
    await this.verifyAndUpdatePaymentAmounts(cartId)
    const { cart, payment } = await this.getCartWithPayment(cartId)

    const planned = payment?.obj?.amountPlanned
    if (
      !payment?.obj ||
      !planned ||
      payment.obj.paymentMethodInfo?.paymentInterface !== provider
    ) {
      throw new BadRequestException(`No ${provider} payment on cart ${cartId}`)
    }

    // A repeated confirmation keeps the first authorization
    if (this.isAuthorized(cart, payment)) {
      return
    }

    try {
      // My Payments drops the transaction state; recording it needs manage_payments
      await this.serverClientService
        .getClient()
        .payments()
        .withId({ ID: payment.id })
        .post({
          body: {
            version: payment.obj.version,
            actions: [
              {
                action: 'addTransaction',
                transaction: {
                  type: 'Authorization',
                  state: 'Success',
                  amount: {
                    centAmount: planned.centAmount,
                    currencyCode: planned.currencyCode,
                  },
                  timestamp: new Date().toISOString(),
                },
              },
            ],
          },
        })
        .execute()
    } catch (error) {
      // A parallel confirmation got there first
      if (hasStatusCode(error) && error.statusCode === 409) {
        const current = await this.getCartWithPayment(cartId)
        if (this.isAuthorized(current.cart, current.payment)) {
          return
        }
      }
      throw error
    }
  }

  /** Swaps a demo authorization of another amount for a fresh payment at the cart total. */
  private async replacePayment(
    cart: CartResponse,
    payment: Payment
  ): Promise<void> {
    const { method, paymentInterface, name } =
      payment.obj?.paymentMethodInfo ?? {}
    if (!method || !paymentInterface) {
      throw new Error(`Payment ${payment.id} has no method to replace it with`)
    }

    const paymentId = await this.createPayment(
      cart.grandTotal.regularPriceInCents,
      cart.currency,
      method,
      paymentInterface,
      method,
      name
    )
    await this.cartService.updateCartWithActions(cart.id, [
      {
        action: 'removePayment',
        payment: { typeId: 'payment', id: payment.id },
      },
      { action: 'addPayment', payment: { typeId: 'payment', id: paymentId } },
    ])
  }

  async setPaymentMethod(
    cartId: string,
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetPaymentMethodRequestSchema.parse(request)

    // System only handles one payment per cart
    const { cart, payment: existingPayment } =
      await this.getCartWithPayment(cartId)

    // If there's an existing payment with Success transactions, check if it matches the requested method
    if (existingPayment && this.hasSuccessTransactions(existingPayment)) {
      const existingMethod = existingPayment.obj?.paymentMethodInfo?.method

      if (existingMethod === validatedRequest.paymentMethodId) {
        // Payment method is already set and has Success transactions - return the already-fetched cart
        return cart
      }

      // Payment has Success transactions but different method - only a demo authorization can be replaced
      if (!this.isReplaceable(existingPayment)) {
        throw new ConflictException(
          'Cannot change payment method: payment has already been successfully processed'
        )
      }
    }

    // If there's an existing payment with the same payment method (without Success transactions),
    // reuse it instead of creating a duplicate
    if (
      existingPayment &&
      existingPayment.obj?.paymentMethodInfo?.method ===
        validatedRequest.paymentMethodId &&
      !this.hasSuccessTransactions(existingPayment)
    ) {
      // Payment with same method already exists and is reusable - return the cart
      return cart
    }

    // Build actions: remove the existing payment if present, then add the new one
    const actions: CartUpdateAction[] = []

    // Unprocessed, or a demo authorization (checked above)
    if (existingPayment) {
      actions.push({
        action: 'removePayment',
        payment: {
          typeId: 'payment',
          id: existingPayment.id,
        },
      })
    }

    // Create a Payment resource
    const cartTotal = cart.grandTotal.regularPriceInCents
    const currencyCode = cart.currency
    const paymentId = await this.createPayment(
      cartTotal,
      currencyCode,
      validatedRequest.paymentMethodId,
      validatedRequest.provider,
      validatedRequest.paymentMethodName,
      validatedRequest.localizedDescription
    )

    // Add the new payment
    actions.push({
      action: 'addPayment',
      payment: {
        typeId: 'payment',
        id: paymentId,
      },
    })

    // Update cart with remove and add actions
    return this.cartService.updateCartWithActions(cartId, actions)
  }

  /**
   * Verifies and updates payment amounts to match cart total
   * This should be called before redirecting to payment provider
   * @param cartId - The cart ID
   * @throws ConflictException if a charged payment, or another provider's authorization, no longer matches the cart total
   */
  async verifyAndUpdatePaymentAmounts(cartId: string): Promise<void> {
    const { cart, payment } = await this.getCartWithPayment(cartId)

    const cartTotal = cart.grandTotal.regularPriceInCents
    const currencyCode = cart.currency

    // System only handles one payment per cart
    // Validate and update payment amount if cart total changed
    // This handles cases where discount codes or other changes modified the cart total
    // after payment was set
    if (payment?.obj) {
      // Check if payment amount matches cart total
      const paymentAmount = payment.obj.amountPlanned?.centAmount
      const paymentCurrency = payment.obj.amountPlanned?.currencyCode

      if (paymentAmount !== cartTotal || paymentCurrency !== currencyCode) {
        if (this.hasSuccessTransactions(payment)) {
          if (this.isReplaceable(payment)) {
            await this.replacePayment(cart, payment)
            return
          }
          // A charge, or another provider's authorization, can't be swapped
          throw new ConflictException(
            `Payment amount (${paymentAmount} ${paymentCurrency}) does not match cart total (${cartTotal} ${currencyCode}). Payment has already been successfully processed and cannot be updated.`
          )
        }

        // Payment has no Success transactions - safe to update the amount
        // This includes payments with no transactions, Pending, Initial, or Failure states
        await this.updatePaymentAmount(
          payment.id,
          payment.obj.version,
          cartTotal,
          currencyCode
        )
      }
    }
  }
}

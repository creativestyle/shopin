import {
  BadRequestException,
  ConflictException,
  Injectable,
  Inject,
  NotFoundException,
  Scope,
  forwardRef,
} from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { SetPaymentMethodRequest } from '@core/contracts/cart/payment-method'
import { SetPaymentMethodRequestSchema } from '@core/contracts/cart/payment-method'
import type {
  PaymentAttempt,
  PaymentStart,
} from '@core/contracts/core/data-source-interfaces'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { ServerClientService } from '@integrations/commercetools-core'
import { UserClientService } from '../client/user-client.service'
import { CartApiResponseSchema } from '../schemas/cart'
import { attemptState, mapCartToResponse } from '../mappers/cart'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { CartService } from './cart.service'

const paymentRef = (id: string) => ({ typeId: 'payment' as const, id })

/**
 * The cart's payment: one commercetools Payment per attempt, by the provider's id (`interfaceId`, which commercetools
 * never changes). The Payment made at method choice becomes the first attempt; a later one gets a Payment of its own.
 * None is ever removed once started, so the shop can tell which paid the order and which are due a refund.
 */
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

  /** The shopper's cart with its payments expanded: the platform's cart, and the cart as the shop sees it. */
  private async getCartWithPayments(cartId: string) {
    const client = await this.userClientService.getClient()
    try {
      const response = await client
        .me()
        .carts()
        .withId({ ID: cartId })
        .get({ queryArgs: { expand: ['paymentInfo.payments[*]'] } })
        .execute()
      const raw = CartApiResponseSchema.parse(response.body)
      return {
        body: response.body,
        raw,
        payments: raw.paymentInfo?.payments ?? [],
        cart: mapCartToResponse(
          raw,
          this.languageProvider.getCurrentLanguage()
        ),
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
  }

  /** The latest payment is reused for the same method; a new method replaces it unless it was started already. */
  async setPaymentMethod(
    cartId: string,
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetPaymentMethodRequestSchema.parse(request)
    const { cart, raw, payments } = await this.getCartWithPayments(cartId)
    const latest = payments.at(-1)
    const info = latest?.obj?.paymentMethodInfo
    if (
      info?.method === validatedRequest.paymentMethodId &&
      info.paymentInterface === validatedRequest.provider
    ) {
      return this.cartService.mapCart(
        raw,
        this.languageProvider.getCurrentLanguage()
      )
    }

    const language = this.languageProvider.getCurrentLanguage()
    const client = await this.userClientService.getClient()
    const { body: payment } = await client
      .me()
      .payments()
      .post({
        body: {
          amountPlanned: {
            centAmount: cart.grandTotal.regularPriceInCents,
            currencyCode: cart.currency,
          },
          paymentMethodInfo: {
            method: validatedRequest.paymentMethodId,
            paymentInterface: validatedRequest.provider,
            // The storefront's descriptions, else the name in the request language
            name: validatedRequest.localizedDescription ?? {
              [language]: validatedRequest.paymentMethodName,
            },
          },
        },
      })
      .execute()
    return this.cartService.updateCartWithActions(
      cartId,
      [
        ...(latest && !latest.obj?.interfaceId
          ? [
              {
                action: 'removePayment' as const,
                payment: paymentRef(latest.id),
              },
            ]
          : []),
        { action: 'addPayment', payment: paymentRef(payment.id) },
      ],
      false,
      undefined,
      // Read before the payment was created: without an answer, a cart moved since then does not show success
      { version: raw.version, remembered: true }
    )
  }

  /**
   * Records the provider's payment as an attempt at the amount it starts at, through the project API (`manage_payments`):
   * a shopper's own Payment can't take an `interfaceId`. A later attempt's Payment belongs to the cart's owner, as the
   * cart requires of a payment it adds.
   */
  async startPayment(cartId: string, payment: PaymentStart): Promise<void> {
    const { body, payments } = await this.getCartWithPayments(cartId)
    const latest = payments.at(-1)
    if (!latest?.obj) {
      throw new BadRequestException('No payment method set for cart')
    }
    // Another attempt began since the caller checked: the first attempt writes only its Payment, not the cart
    if (
      payments.findLast(({ obj }) => obj?.interfaceId)?.obj?.interfaceId !==
      payment.after
    ) {
      throw new ConflictException('Another payment of the cart started')
    }
    const amountPlanned = {
      centAmount:
        payment.amount.discountedPriceInCents ??
        payment.amount.regularPriceInCents,
      currencyCode: payment.amount.currency,
    }
    const api = this.serverClientService.getClient().payments()
    try {
      if (!latest.obj.interfaceId) {
        // The first attempt: the method-choice Payment
        await api
          .withId({ ID: latest.id })
          .post({
            body: {
              version: latest.obj.version,
              actions: [
                { action: 'setInterfaceId', interfaceId: payment.id },
                { action: 'changeAmountPlanned', amount: amountPlanned },
              ],
            },
          })
          .execute()
        return
      }
      const { body: created } = await api
        .post({
          body: {
            amountPlanned,
            interfaceId: payment.id,
            paymentMethodInfo: latest.obj.paymentMethodInfo,
            ...(body.customerId
              ? { customer: { typeId: 'customer', id: body.customerId } }
              : { anonymousId: body.anonymousId }),
          },
        })
        .execute()
      // At the cart version read, so a start racing this one is refused
      await this.cartService.updateCartWithActions(
        cartId,
        [{ action: 'addPayment', payment: paymentRef(created.id) }],
        false,
        body.version
      )
    } catch (error) {
      // Another start won meanwhile: the Payment or the cart changed since they were read
      if (hasStatusCode(error) && error.statusCode === 409) {
        throw new ConflictException('Another payment of the cart started')
      }
      throw error
    }
  }

  async getPaymentAttempts(cartId: string): Promise<PaymentAttempt[]> {
    const { payments } = await this.getCartWithPayments(cartId)
    return payments.flatMap(({ obj }) =>
      obj?.interfaceId
        ? [{ id: obj.interfaceId, state: attemptState(obj) }]
        : []
    )
  }
}

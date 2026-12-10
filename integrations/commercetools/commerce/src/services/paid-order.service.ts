import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Scope,
  UnprocessableEntityException,
} from '@nestjs/common'
import type {
  ConfirmedPayment,
  PaidOrder,
  PaidOrderService as PaidOrderPort,
} from '@core/contracts/core/data-source-interfaces'
import { isSameAmount } from '@core/contracts/core/basic-price'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderResponseSchema } from '@core/contracts/order/order'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type {
  TransactionState,
  TransactionType,
} from '@commercetools/platform-sdk'
import { ServerClientService } from '@integrations/commercetools-core'
import { CartApiResponseSchema, type CartApiResponse } from '../schemas/cart'
import { OrderApiResponseSchema } from '../schemas/order'
import { attemptState, mapCartToResponse } from '../mappers/cart'
import { mapOrderToResponse } from '../mappers/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { OrderService } from './order.service'

const expand = OrderService.ORDER_EXPAND

/** The transaction type of what the provider took. */
const taken = (payment: ConfirmedPayment): TransactionType =>
  payment.status === 'paid' ? 'Charge' : 'Authorization'

/** The cart's attempt for the provider's payment: its commercetools Payment, by `interfaceId`. */
const findAttempt = (cart: CartApiResponse, paymentId: string) =>
  cart.paymentInfo?.payments?.find(({ obj }) => obj?.interfaceId === paymentId)

/** A commercetools refusal as the port's: 409 the cart or payment changed, 400/422 refused for good, else as is. */
function refusal(error: unknown) {
  if (hasStatusCode(error) && error.statusCode === 409) {
    return new ConflictException('The cart or its payment changed')
  }
  // Refused for good (a discount no longer applies, stock checked at order). Anything else (no answer, 401/403,
  // 429, 5xx) may still succeed later, or needs an operator, not a refund
  if (
    hasStatusCode(error) &&
    (error.statusCode === 400 || error.statusCode === 422)
  ) {
    return new UnprocessableEntityException('The cart cannot be ordered')
  }
  return error
}

/**
 * A paid cart's order through the project API (the server client, `manage_orders`), with no shopper session: the
 * BFF calls it only for the cart the payment integration confirmed as paid. The order keeps the cart's customer or
 * anonymous id, so the shopper sees it as their own.
 */
@Injectable({ scope: Scope.REQUEST })
export class PaidOrderService implements PaidOrderPort {
  constructor(
    private readonly serverClientService: ServerClientService,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  private toOrder(body: unknown): OrderResponse {
    return OrderResponseSchema.parse(
      mapOrderToResponse(
        OrderApiResponseSchema.parse(body),
        this.languageProvider.getCurrentLanguage()
      )
    )
  }

  private async getRawCart(cartId: string) {
    try {
      const response = await this.serverClientService
        .getClient()
        .carts()
        .withId({ ID: cartId })
        .get({ queryArgs: { expand } })
        .execute()
      return response.body
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new NotFoundException(`Cart not found: ${cartId}`)
      }
      throw error
    }
  }

  /**
   * Records what the provider took, if not yet, and a release of it the payment service has not accepted yet (a
   * Refund, or a CancelAuthorization for an authorization): an operator, a refund job or a connector picks it up. A
   * cart that is gone (commercetools deletes idle carts) leaves its Payments behind.
   */
  async markRefundDue(cartId: string, payment: ConfirmedPayment) {
    const raw = await this.getRawCart(cartId).catch((error: unknown) => {
      if (error instanceof NotFoundException) {
        return undefined
      }
      throw error
    })
    // A Payment outlives its cart, and leaves it when a method change raced its start: then found by itself
    const attempt =
      (raw && findAttempt(CartApiResponseSchema.parse(raw), payment.id)) ||
      (await this.findPayment(payment.id))
    const state = attemptState(attempt?.obj)
    if (!attempt?.obj || state === 'refundDue') {
      return
    }
    const authorized = payment.status === 'authorized'
    try {
      await this.addTransactions(attempt.id, attempt.obj.version, payment, [
        ...(state === 'started'
          ? [{ type: taken(payment), state: 'Success' as const }]
          : []),
        {
          type: authorized ? 'CancelAuthorization' : 'Refund',
          state: 'Initial',
        },
      ])
    } catch (error) {
      throw refusal(error)
    }
  }

  private async findPayment(paymentId: string) {
    const { results } = (
      await this.serverClientService
        .getClient()
        .payments()
        .get({
          queryArgs: {
            where: `interfaceId=${JSON.stringify(paymentId)}`,
            limit: 1,
          },
        })
        .execute()
    ).body
    return results[0] && { id: results[0].id, obj: results[0] }
  }

  async findOrder(cartId: string): Promise<PaidOrder | null> {
    const response = await this.serverClientService
      .getClient()
      .orders()
      // JSON quoting escapes quotes and backslashes in the predicate's string literal
      .get({
        queryArgs: {
          where: `cart(id=${JSON.stringify(cartId)})`,
          limit: 1,
          expand,
        },
      })
      .execute()
    const [order] = response.body.results
    if (!order) {
      return null
    }
    const { paymentInfo } = OrderApiResponseSchema.parse(order)
    // The attempt createOrder recorded as paid before the order
    const paidBy = paymentInfo?.payments?.find(
      ({ obj }) => attemptState(obj) === 'paid'
    )
    return { order: this.toOrder(order), paymentId: paidBy?.obj?.interfaceId }
  }

  async createOrder(
    cartId: string,
    payment: ConfirmedPayment
  ): Promise<OrderResponse | null> {
    const raw = await this.getRawCart(cartId)
    // Ordered by the other caller (the provider's confirmation or the shopper's return) since it looked
    if (raw.cartState === 'Ordered') {
      throw new ConflictException('The cart was already ordered')
    }
    const parsed = CartApiResponseSchema.parse(raw)
    const cart = mapCartToResponse(
      parsed,
      this.languageProvider.getCurrentLanguage()
    )
    if (!isSameAmount(cart.grandTotal, payment.amount)) {
      return null
    }
    try {
      await this.recordPayment(parsed, payment)
      // The version checked: commercetools refuses the order (409) if the cart changed since
      const response = await this.serverClientService
        .getClient()
        .orders()
        .post({
          body: { cart: { typeId: 'cart', id: cartId }, version: raw.version },
          queryArgs: { expand },
        })
        .execute()
      return this.toOrder(response.body)
    } catch (error) {
      throw refusal(error)
    }
  }

  /** Records the confirmed payment on its attempt, so the order names the payment that paid it. */
  private async recordPayment(
    cart: CartApiResponse,
    payment: ConfirmedPayment
  ) {
    const attempt = findAttempt(cart, payment.id)
    const state = attemptState(attempt?.obj)
    if (!attempt?.obj || state === 'refundDue') {
      throw new UnprocessableEntityException(
        'No payment of this id to order the cart for'
      )
    }
    if (state === 'started') {
      // Not recorded by this payment's earlier settling, whose order failed
      await this.addTransactions(attempt.id, attempt.obj.version, payment, [
        { type: taken(payment), state: 'Success' },
      ])
    }
  }

  private async addTransactions(
    id: string,
    version: number,
    payment: ConfirmedPayment,
    transactions: { type: TransactionType; state: TransactionState }[]
  ) {
    await this.serverClientService
      .getClient()
      .payments()
      .withId({ ID: id })
      .post({
        body: {
          version,
          actions: transactions.map((transaction) => ({
            action: 'addTransaction' as const,
            transaction: {
              ...transaction,
              amount: {
                // The amount the provider confirmed
                centAmount:
                  payment.amount.discountedPriceInCents ??
                  payment.amount.regularPriceInCents,
                currencyCode: payment.amount.currency,
              },
              // The attempt's own provider id: what attemptState reads the shop's mark by
              interactionId: payment.id,
            },
          })),
        },
      })
      .execute()
  }
}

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
import { ServerClientService } from '@integrations/commercetools-core'
import { CartApiResponseSchema, type CartApiResponse } from '../schemas/cart'
import { OrderApiResponseSchema } from '../schemas/order'
import { mapCartToResponse } from '../mappers/cart'
import { mapOrderToResponse } from '../mappers/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { OrderService } from './order.service'

const expand = OrderService.ORDER_EXPAND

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
    // The provider's id recorded on the cart's payment before the order (createOrder)
    const paymentId = paymentInfo?.payments?.[0]?.obj?.interfaceId
    return { order: this.toOrder(order), paymentId }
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

  /**
   * Records the confirmed payment on the cart's one commercetools Payment (made at method choice), so its order
   * names the payment that paid it: the provider's id as `interfaceId`, which commercetools never changes once set,
   * and a successful transaction. A cart with no Payment, or one another payment recorded, is refused for good.
   */
  private async recordPayment(
    cart: CartApiResponse,
    payment: ConfirmedPayment
  ) {
    const payments = cart.paymentInfo?.payments ?? []
    const [{ id, obj } = {}] = payments
    if (payments.length !== 1 || !id || !obj) {
      throw new UnprocessableEntityException(
        'The cart has no payment to record'
      )
    }
    if (obj.interfaceId === payment.id) {
      // Recorded by this payment's earlier settling, whose order failed
      return
    }
    if (obj.interfaceId) {
      throw new UnprocessableEntityException(
        "The cart's payment was recorded for another payment"
      )
    }
    await this.serverClientService
      .getClient()
      .payments()
      .withId({ ID: id })
      .post({
        body: {
          version: obj.version,
          actions: [
            { action: 'setInterfaceId', interfaceId: payment.id },
            {
              action: 'addTransaction',
              transaction: {
                type: payment.status === 'paid' ? 'Charge' : 'Authorization',
                amount: {
                  // The amount isSameAmount checked
                  centAmount:
                    payment.amount.discountedPriceInCents ??
                    payment.amount.regularPriceInCents,
                  currencyCode: payment.amount.currency,
                },
                state: 'Success',
                interactionId: payment.id,
              },
            },
          ],
        },
      })
      .execute()
  }
}

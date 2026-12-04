import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Scope,
  UnprocessableEntityException,
} from '@nestjs/common'
import type { PaidOrderService as PaidOrderPort } from '@core/contracts/core/data-source-interfaces'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import { isSameAmount } from '@core/contracts/core/basic-price'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderResponseSchema } from '@core/contracts/order/order'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { ServerClientService } from '@integrations/commercetools-core'
import { CartApiResponseSchema } from '../schemas/cart'
import { OrderApiResponseSchema } from '../schemas/order'
import { mapCartToResponse } from '../mappers/cart'
import { mapOrderToResponse } from '../mappers/order'
import { isNotFoundError } from '../helpers/is-not-found-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { OrderService } from './order.service'

const expand = OrderService.ORDER_EXPAND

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

  async findOrder(cartId: string): Promise<OrderResponse | null> {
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
    const order = response.body.results[0]
    return order ? this.toOrder(order) : null
  }

  async createOrder(
    cartId: string,
    paid: BasicPriceResponse
  ): Promise<OrderResponse | null> {
    const raw = await this.getRawCart(cartId)
    // Ordered by the other caller (the provider's confirmation or the shopper's return) since it looked
    if (raw.cartState === 'Ordered') {
      throw new ConflictException('The cart was already ordered')
    }
    const cart = mapCartToResponse(
      CartApiResponseSchema.parse(raw),
      this.languageProvider.getCurrentLanguage()
    )
    if (!isSameAmount(cart.grandTotal, paid)) {
      return null
    }
    try {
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
      if (hasStatusCode(error) && error.statusCode === 409) {
        throw new ConflictException('The cart changed or was already ordered')
      }
      // Refused for good (a discount no longer applies, stock checked at order). Anything else (no answer, 401/403,
      // 429, 5xx) may still succeed later, or needs an operator, not a refund
      if (
        hasStatusCode(error) &&
        (error.statusCode === 400 || error.statusCode === 422)
      ) {
        throw new UnprocessableEntityException('The cart cannot be ordered')
      }
      throw error
    }
  }
}

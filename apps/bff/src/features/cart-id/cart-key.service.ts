import { Injectable, Inject, Scope } from '@nestjs/common'
import { LANGUAGE_TOKEN } from '@core/i18n'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import type { LanguageProvider } from '../../common/language/language.provider'
import { SELECTION, type RequestSelection } from '../../shop/shop'
import { getCartKey, isCartKeyOfCommerce } from './cart.utils'

/**
 * Service for generating cart keys based on currency, user type and the request's commerce.
 * Carts are scoped per currency; stores sharing a currency share a guest cart.
 */
@Injectable({
  scope: Scope.REQUEST,
})
export class CartKeyService {
  constructor(
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    @Inject(SELECTION) private readonly request: RequestSelection
  ) {}

  getCurrentCurrency(): string {
    return resolveCurrencyFromLanguage(
      this.languageProvider.getCurrentLanguage()
    )
  }

  getCartKeys(): { loggedInCartKey: string; guestCartKey: string } {
    const currency = this.getCurrentCurrency()
    return {
      loggedInCartKey: getCartKey(currency, false, this.request.cookieSuffix),
      guestCartKey: getCartKey(currency, true, this.request.cookieSuffix),
    }
  }

  getLoggedInCartKey(): string {
    return getCartKey(
      this.getCurrentCurrency(),
      false,
      this.request.cookieSuffix
    )
  }

  getGuestCartKey(): string {
    return getCartKey(
      this.getCurrentCurrency(),
      true,
      this.request.cookieSuffix
    )
  }

  getCartKey(isGuest: boolean): string {
    return getCartKey(
      this.getCurrentCurrency(),
      isGuest,
      this.request.cookieSuffix
    )
  }

  /** Whether a cart cookie belongs to this request's commerce. */
  isOwnCartKey(key: string): boolean {
    return isCartKeyOfCommerce(
      key,
      this.request.cookieSuffix,
      this.request.otherCookieSuffixes
    )
  }
}

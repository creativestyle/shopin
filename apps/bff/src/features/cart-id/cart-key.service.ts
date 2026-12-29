import { Injectable, Inject, Scope } from '@nestjs/common'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '../../common/language/language.provider'
import { SELECTION, type RequestSelection } from '../../shop/shop'
import { getCartKey, isCartKeyOfCommerce } from './cart.utils'

/**
 * Service for generating cart keys based on the language's store, user type and the request's commerce.
 */
@Injectable({
  scope: Scope.REQUEST,
})
export class CartKeyService {
  constructor(
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    @Inject(SELECTION) private readonly request: RequestSelection
  ) {}

  getLoggedInCartKey(): string {
    return this.cartKey(false)
  }

  getGuestCartKey(): string {
    return this.cartKey(true)
  }

  private cartKey(isGuest: boolean): string {
    return getCartKey(
      this.languageProvider.getCurrentLanguage(),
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

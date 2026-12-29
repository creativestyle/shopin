import { Injectable, Scope } from '@nestjs/common'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CART_ID_COOKIE_CONFIG, CART_VERSION_COOKIE } from '@config/constants'
import { CookieService } from '../../common/storage/cookie.service'

/** Enough of the cart id to tell the shopper's carts apart, without giving it away */
const keyOf = (cartId: string) => cartId.slice(-8)

/**
 * The version of the cart last answered or looked up, kept in the browser: the next update sends it instead of
 * reading the cart first. Only a hint, since the browser can change it and another tab or a payment can make it old:
 * the platform refuses a wrong version, and the update then goes once more at the one read.
 */
@Injectable({ scope: Scope.REQUEST })
export class CartVersionService {
  constructor(private readonly cookieService: CookieService) {}

  remember({ id, version }: Pick<CartResponse, 'id' | 'version'>): void {
    if (version === undefined) {
      return
    }
    const options = this.cookieService.createCookieOptions(
      CART_ID_COOKIE_CONFIG.MAX_AGE * 1000,
      {
        httpOnly: CART_ID_COOKIE_CONFIG.HTTP_ONLY,
        sameSite: CART_ID_COOKIE_CONFIG.SAME_SITE,
      }
    )
    this.cookieService.setCookie(
      CART_VERSION_COOKIE,
      `${keyOf(id)}.${version}`,
      options,
      true
    )
  }

  /** Undefined when the last answer was another cart, or the cookie is not one of ours. */
  known(cartId: string): number | undefined {
    const cookie = this.cookieService.getCookie(CART_VERSION_COOKIE, true) ?? ''
    // 15 digits: always a safe integer
    const [, key, version] = /^(.*)\.(\d{1,15})$/.exec(cookie) ?? []
    return key === keyOf(cartId) ? Number(version) : undefined
  }
}

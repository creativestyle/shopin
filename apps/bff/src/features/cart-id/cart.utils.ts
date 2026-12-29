import {
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
  I18N_CONFIG,
} from '@config/constants'

/**
 * The cart cookie's name: `{prefix}-{language}`, plus the commerce integration's id when it is not the config's
 * default (a demo visitor's choice). Each language has one store, so a store's cart is found again after a switch, also
 * when two stores share a currency. Two languages given the same store keep a guest cart each.
 *
 * Examples: `cart-guest-en-US`, `cart-logged-de-DE`, `cart-guest-en-US-mock`
 */
export function getCartKey(
  language: string,
  isGuest: boolean,
  suffix?: string
): string {
  const prefix = isGuest
    ? CART_ID_COOKIE_PREFIX_GUEST
    : CART_ID_COOKIE_PREFIX_LOGGED
  return [prefix, language, ...(suffix ? [suffix] : [])].join('-')
}

/** Whether a cart cookie key belongs to this commerce (its suffix, or none of the others'). */
export function isCartKeyOfCommerce(
  key: string,
  suffix: string | undefined,
  otherSuffixes: string[]
): boolean {
  // Whole names: a language tag and an integration id may both hold a `-`
  const isKeyWith = (ending: string) =>
    I18N_CONFIG.supportedLocales.some((language) =>
      [true, false].some((guest) => key === getCartKey(language, guest, ending))
    )
  return suffix ? isKeyWith(suffix) : !otherSuffixes.some(isKeyWith)
}

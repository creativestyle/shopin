import {
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
} from '@config/constants'

/**
 * Generate a cart cookie key based on currency and user type.
 *
 * The key format is: `{prefix}-{currency}` where:
 * - prefix is either `cart-guest` or `cart-logged` depending on user type
 * - currency is the ISO 4217 currency code that identifies the pricing context (e.g. 'USD', 'EUR')
 *
 * Using currency (not a store or language key) ensures stores sharing a currency
 * share a guest cart, and avoids breaking existing cookies when stores are reconfigured.
 *
 * Examples:
 * - Guest cart on the US store:     `cart-guest-USD`
 * - Logged-in cart on the EU store: `cart-logged-EUR`
 * - Guest cart of a demo visitor on another commerce (mock): `cart-guest-USD-mock`
 *
 * @param currency - The ISO 4217 currency code (e.g. 'USD', 'EUR')
 * @param isGuest - Whether the cart is for a guest user (default: true)
 * @param suffix - The commerce integration's id when it is not the config's default (a demo visitor's choice)
 * @returns The cart cookie key
 */
export function getCartKey(
  currency: string,
  isGuest: boolean = true,
  suffix?: string
): string {
  const prefix = isGuest
    ? CART_ID_COOKIE_PREFIX_GUEST
    : CART_ID_COOKIE_PREFIX_LOGGED
  return suffix ? `${prefix}-${currency}-${suffix}` : `${prefix}-${currency}`
}

/** Whether a cart cookie key belongs to this commerce (its suffix, or none of the others'). */
export function isCartKeyOfCommerce(
  key: string,
  suffix: string | undefined,
  otherSuffixes: string[]
): boolean {
  // What follows `<prefix>-<currency>`: currencies hold no `-`, integration ids may
  const keySuffix = key.split('-').slice(3).join('-')
  return suffix ? keySuffix === suffix : !otherSuffixes.includes(keySuffix)
}

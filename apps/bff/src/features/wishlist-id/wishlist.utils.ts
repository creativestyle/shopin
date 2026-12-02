import {
  WISHLIST_ID_COOKIE_PREFIX_GUEST,
  WISHLIST_ID_COOKIE_PREFIX_LOGGED,
} from '@config/constants'

/**
 * Generate a wishlist cookie key based on user type and data source.
 *
 * Wishlist cookies are NOT currency-specific - they persist across language/currency switches.
 * A commerce other than the config's default (a demo visitor's choice) gets its id as suffix, like cart cookies.
 */
export function getWishlistKey(
  isGuest: boolean = true,
  suffix?: string
): string {
  const prefix = isGuest
    ? WISHLIST_ID_COOKIE_PREFIX_GUEST
    : WISHLIST_ID_COOKIE_PREFIX_LOGGED
  return suffix ? `${prefix}-${suffix}` : prefix
}

import type { LineItemResponse } from '@core/contracts/cart/cart'
import { buildProductPath } from '@config/constants'

/**
 * Build a human-readable variant string from line item attributes
 * (e.g. "Color: Blue · Size: M"). Known keys are translated via `labelFor`,
 * unknown keys fall back to the raw key.
 */
export function formatItemAttributes(
  attributes: LineItemResponse['attributes'],
  labelFor: (key: string) => string
): string {
  if (!attributes) {
    return ''
  }
  return Object.entries(attributes)
    .map(([key, value]) => `${labelFor(key)}: ${value}`)
    .join(' · ')
}

/**
 * Generate product href from line item
 */
export function getProductHref(productSlug: string | undefined): string {
  return productSlug ? buildProductPath(productSlug) : '#'
}

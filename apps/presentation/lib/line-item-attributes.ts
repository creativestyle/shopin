import type { LineItemResponse } from '@core/contracts/cart/cart'

const KNOWN_ATTRIBUTE_KEYS = ['color', 'size'] as const

type KnownAttributeKey = (typeof KNOWN_ATTRIBUTE_KEYS)[number]

function isKnownAttributeKey(key: string): key is KnownAttributeKey {
  return (KNOWN_ATTRIBUTE_KEYS as readonly string[]).includes(key)
}

/**
 * Translated label for an attribute key (case-insensitive), or the raw key if unknown.
 */
export function labelForAttribute(
  key: string,
  translate: (key: `item.${KnownAttributeKey}`) => string
): string {
  const normalizedKey = key.toLowerCase()
  return isKnownAttributeKey(normalizedKey)
    ? translate(`item.${normalizedKey}`)
    : key
}

/** A line as the shopper knows it: its name and the values that tell its variant apart (e.g. "Shirt (Blue, M)"). */
export function lineItemLabel(
  item: Pick<LineItemResponse, 'name' | 'variantAttributes'>
): string {
  const variant = item.variantAttributes?.map(({ value }) => value).join(', ')
  return variant ? `${item.name} (${variant})` : item.name
}

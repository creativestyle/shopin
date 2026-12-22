import type { LineItemResponse } from '@core/contracts/cart/cart'
import { buildProductPath, urlPrefixToRfc } from '@config/constants'

/**
 * Build a human-readable variant string (e.g. "Color: Blue · Size: M") from the platform's
 * variant attributes, else from the line item attributes, their keys labelled via `labelFor`.
 */
export function formatItemAttributes(
  item: Pick<LineItemResponse, 'attributes' | 'variantAttributes'>,
  labelFor: (key: string) => string
): string {
  const entries = item.variantAttributes?.length
    ? item.variantAttributes.map(({ label, value }) => [label, value])
    : Object.entries(item.attributes ?? {}).map(([key, value]) => [
        labelFor(key),
        value,
      ])
  return entries.map(([label, value]) => `${label}: ${value}`).join(' · ')
}

/** The line's product page in the page's language, if any. With slugByLocale, productSlug may be another language's. */
export function getProductHref(
  { productSlug, slugByLocale }: LineItemResponse,
  locale: string
): string | undefined {
  const slug = slugByLocale ? slugByLocale[urlPrefixToRfc(locale)] : productSlug
  return slug ? buildProductPath(slug) : undefined
}

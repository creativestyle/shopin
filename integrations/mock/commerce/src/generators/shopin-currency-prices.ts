import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { generateSeed } from '../helpers/generateSeed'
import { discountBadge } from './shopin-badges'

/** Products priced in each currency on their own, listed first on `categorySlug`; see the README. */
export const CURRENCY_PRICES = {
  categorySlug: 'e2e-currency-prices',
  lamp: 'e2e-currency-priced-lamp',
  chair: 'e2e-currency-priced-chair',
  desk: 'e2e-currency-priced-desk',
} as const

interface CurrencyPrice {
  regular: number
  discounted?: number
}

// Minor units: each currency orders them otherwise, discounts another one and reaches past the other's range; in EUR the desk's discount moves it past the chair
const PRICES: Record<string, Record<string, CurrencyPrice>> = {
  [CURRENCY_PRICES.lamp]: { USD: { regular: 1500 }, EUR: { regular: 12900 } },
  [CURRENCY_PRICES.chair]: {
    USD: { regular: 4900, discounted: 3900 },
    EUR: { regular: 4500 },
  },
  [CURRENCY_PRICES.desk]: {
    USD: { regular: 9900 },
    EUR: { regular: 5900, discounted: 1900 },
  },
}

// Best-selling first: desk, lamp, chair, which is neither their listed order nor a price order
const UNITS_SOLD: Record<string, number> = {
  [CURRENCY_PRICES.desk]: 40,
  [CURRENCY_PRICES.lamp]: 25,
  [CURRENCY_PRICES.chair]: 10,
}

/** Units of the product sold in the recent period; a product that is no fixture has a number made from its slug */
export const unitsSold = (slug: string): number =>
  UNITS_SOLD[slug] ?? generateSeed(slug) % 100

/** The product's own price in `currency`, if it has one */
function currencyPrice(
  slug: string,
  currency: string
): BasicPriceResponse | undefined {
  const price = PRICES[slug]?.[currency]
  return (
    price && {
      regularPriceInCents: price.regular,
      ...(price.discounted !== undefined && {
        discountedPriceInCents: price.discounted,
      }),
      currency,
      fractionDigits: 2,
    }
  )
}

/** The card with its price in `currency` over it */
export function withCurrencyCardPrice<T extends ProductCardResponse>(
  card: T,
  currency: string
): T {
  const price = currencyPrice(card.slug, currency)
  return price ? { ...card, price } : card
}

/** The product page's data with its price in `currency`, and that price's discount badge, over it */
export function withCurrencyProductPrice(
  product: ProductDetailsResponse,
  slug: string,
  currency: string
): ProductDetailsResponse {
  const price = currencyPrice(slug, currency)
  if (!price) {
    return product
  }
  const discount = discountBadge(price)
  const others = product.badges?.filter((b) => !b.text.startsWith('-')) ?? []
  return {
    ...product,
    price,
    badges: discount ? [discount, ...others] : others,
  }
}

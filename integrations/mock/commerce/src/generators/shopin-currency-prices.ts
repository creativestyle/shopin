import {
  applicableTiers,
  tierFor,
  type BasicPriceResponse,
  type PriceTier,
} from '@core/contracts/core/basic-price'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { discountBadge } from './shopin-badges'

/** Products priced in each currency on their own, listed first on `categorySlug`; see the README. */
export const CURRENCY_PRICES = {
  categorySlug: 'e2e-currency-prices',
  lamp: 'e2e-currency-priced-lamp',
  chair: 'e2e-currency-priced-chair',
  desk: 'e2e-currency-priced-desk',
} as const

/** Products with quantity price tiers, the same amounts in every currency; `onSale` has a product discount too, so none applies. */
export const TIERED_PRICES = {
  product: 'e2e-tiered-price',
  onSale: 'e2e-tiered-price-on-sale',
} as const

interface CurrencyPrice {
  regular: number
  discounted?: number
  tiers?: PriceTier[]
}

// Not in order: a platform may list them in any
const TIERED: CurrencyPrice = {
  regular: 2000,
  tiers: [
    { minimumQuantity: 10, unitPriceInCents: 1650 },
    { minimumQuantity: 5, unitPriceInCents: 1800 },
  ],
}
const TIERED_ON_SALE: CurrencyPrice = { ...TIERED, discounted: 1600 }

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
  [TIERED_PRICES.product]: { USD: TIERED, EUR: TIERED },
  [TIERED_PRICES.onSale]: { USD: TIERED_ON_SALE, EUR: TIERED_ON_SALE },
}

const tiersOf = ({ tiers, discounted }: CurrencyPrice) =>
  applicableTiers(tiers, discounted !== undefined)

/** What each of `quantity` units of a TIERED_PRICES product costs in the cart; undefined for any other product */
export function tieredUnitPriceInCents(
  slug: string | undefined,
  currency: string,
  quantity: number
): number | undefined {
  const price = PRICES[slug ?? '']?.[currency]
  return price?.tiers
    ? (tierFor(tiersOf(price), quantity)?.unitPriceInCents ??
        price.discounted ??
        price.regular)
    : undefined
}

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

/** The product page's data with its price in `currency`, its quantity tiers and its discount badge over it */
export function withCurrencyProductPrice(
  product: ProductDetailsResponse,
  slug: string,
  currency: string
): ProductDetailsResponse {
  const price = currencyPrice(slug, currency)
  if (!price) {
    return product
  }
  const tiers = tiersOf(PRICES[slug]![currency]!)
  const discount = discountBadge(price)
  const others = product.badges?.filter((b) => !b.text.startsWith('-')) ?? []
  return {
    ...product,
    price: { ...price, ...(tiers.length > 0 && { tiers }) },
    badges: discount ? [discount, ...others] : others,
  }
}

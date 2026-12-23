import {
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS,
  type ListingSortOption,
} from '@config/constants'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'
import { unitsSold, type ProductCardWithAttributes } from '../generators'

export interface ProductCardFilterOptions {
  filters?: Filters
  saleOnly?: boolean
  priceMin?: number
  priceMax?: number
}

function getEffectivePrice(
  product: ProductCardWithAttributes
): number | undefined {
  if (!product.price) {
    return undefined
  }
  return (
    product.price.discountedPriceInCents ?? product.price.regularPriceInCents
  )
}

/** The lowest and highest price the cards show, in `currency` with the decimal places of the cards' prices */
export function calculatePriceRange(
  products: ProductCardWithAttributes[],
  currency: string
): PriceRange {
  const prices = products
    .map(getEffectivePrice)
    .filter((price): price is number => price !== undefined)
  const fractionDigits =
    products.find((product) => product.price)?.price?.fractionDigits ??
    currencyMinorUnits(currency)
  if (prices.length === 0) {
    return { minPriceInCents: 0, maxPriceInCents: 0, currency, fractionDigits }
  }
  return {
    minPriceInCents: Math.min(...prices),
    maxPriceInCents: Math.max(...prices),
    currency,
    fractionDigits,
  }
}

function matchesAttributeFilters(
  product: ProductCardWithAttributes,
  filters: NonNullable<Filters>
): boolean {
  for (const [attrName, values] of Object.entries(filters)) {
    if (!values || values.length === 0) {
      continue
    }

    const productValue =
      product.attributes[attrName as keyof typeof product.attributes]
    if (!productValue) {
      continue
    }

    // Exact match since values include format like "White:#FFFFFF"
    if (!values.some((v) => v === productValue)) {
      return false
    }
  }
  return true
}

export function filterProductCards(
  products: ProductCardWithAttributes[],
  { filters, saleOnly, priceMin, priceMax }: ProductCardFilterOptions
): ProductCardWithAttributes[] {
  return products.filter((product) => {
    if (filters && !matchesAttributeFilters(product, filters)) {
      return false
    }
    if (saleOnly && product.price?.discountedPriceInCents === undefined) {
      return false
    }
    if (priceMin === undefined && priceMax === undefined) {
      return true
    }
    const price = getEffectivePrice(product)
    if (price === undefined) {
      return false
    }
    if (priceMin !== undefined && price < priceMin) {
      return false
    }
    if (priceMax !== undefined && price > priceMax) {
      return false
    }
    return true
  })
}

/**
 * Orders the cards by price, name or units sold. The mock has no creation dates: its catalogue is generated newest
 * first, so `newest` keeps the generated order.
 */
export function sortProductCards(
  products: ProductCardWithAttributes[],
  sort: ListingSortOption
): ProductCardWithAttributes[] {
  const byPrice =
    (direction: 1 | -1) =>
    (a: ProductCardWithAttributes, b: ProductCardWithAttributes) => {
      const priceA = getEffectivePrice(a)
      const priceB = getEffectivePrice(b)
      // Cards without a price go last, whatever the direction
      if (priceA === undefined || priceB === undefined) {
        return Number(priceA === undefined) - Number(priceB === undefined)
      }
      return direction * (priceA - priceB)
    }
  switch (sort) {
    case SORT_OPTIONS.PRICE_ASC:
      return [...products].sort(byPrice(1))
    case SORT_OPTIONS.PRICE_DESC:
      return [...products].sort(byPrice(-1))
    case SORT_OPTIONS.NAME_ASC:
      return [...products].sort((a, b) => a.name.localeCompare(b.name))
    case SORT_OPTIONS.NAME_DESC:
      return [...products].sort((a, b) => b.name.localeCompare(a.name))
    case OPTIONAL_SORT_OPTIONS.BEST_SELLING:
      // Equal units keep the generated order, newest first
      return [...products].sort((a, b) => unitsSold(b) - unitsSold(a))
    case SORT_OPTIONS.BEST_MATCH:
    case SORT_OPTIONS.NEWEST:
      return products
    default: {
      // A new sort option fails to compile here until the mock sorts by it
      const unsupported: never = sort
      throw new Error(`Unsupported sort option: ${String(unsupported)}`)
    }
  }
}

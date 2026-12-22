import type {
  ProductSearchFacetResult,
  ProductSearchFacetResultStats,
} from '@commercetools/platform-sdk'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { currencyMinorUnits } from '@core/contracts/core/currency-minor-units'
import type { ProductProjectionApiResponse } from '../schemas/product-projection'

/** The decimal places of the currency's cent amounts: a listed cent precision price's, else ISO 4217's */
export function centAmountDigits(
  projections: ProductProjectionApiResponse[],
  currency: string
): number {
  const value = projections
    .flatMap((product) => [product.masterVariant, ...(product.variants ?? [])])
    .map((variant) => variant.price?.value)
    .find(
      (money) =>
        money?.type === 'centPrecision' && money.currencyCode === currency
    )
  return value?.fractionDigits ?? currencyMinorUnits(currency)
}

/** The range of the price stats facet, in `money`'s currency; none when no price is in scope */
export function extractPriceRange(
  facetResults: ProductSearchFacetResult[] | undefined,
  money: Pick<PriceRange, 'currency' | 'fractionDigits'>
): PriceRange | undefined {
  const stats = facetResults?.find((f) => f.name === 'price-facet') as
    | Partial<ProductSearchFacetResultStats>
    | undefined
  const min = Number(stats?.min)
  const max = Number(stats?.max)
  if (!stats?.count || !Number.isFinite(min) || !Number.isFinite(max)) {
    return undefined
  }
  return {
    minPriceInCents: Math.floor(min),
    maxPriceInCents: Math.ceil(max),
    ...money,
  }
}

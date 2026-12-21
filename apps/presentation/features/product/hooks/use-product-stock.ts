'use client'

import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { useBffFetchClient } from '@/lib/bff/core/bff-fetch-client'
import { ProductService } from '../lib/product-service'
import { productKeys } from '../product-keys'
import { getProductStock, type ProductStock } from '../product-stock'

export type StockProduct = Pick<
  ProductDetailsResponse,
  'id' | 'variantId' | 'variants'
>

/** The variants with their stock read when the page is viewed, as the page may be cached from before an order; until then the page's. */
export function useFreshVariants(
  product: StockProduct
): StockProduct['variants'] {
  const bffFetch = useBffFetchClient()
  const locale = useLocale()
  const variantIds = (product.variants ?? []).map(({ id }) => id)
  const { data } = useQuery({
    queryKey: productKeys.stock(product.id, variantIds, locale),
    queryFn: () =>
      new ProductService(bffFetch).getProductStock(product.id, variantIds),
    // Only a variant that tracks stock can have sold out since
    enabled: !!product.variants?.some((v) => v.availableQuantity !== undefined),
    staleTime: 0,
  })
  if (!data) {
    return product.variants
  }
  const fresh = new Map(data.variants.map((v) => [v.id, v]))
  return product.variants?.map((variant) => {
    const read = fresh.get(variant.id)
    return read
      ? { ...variant, availableQuantity: read.availableQuantity }
      : variant
  })
}

/** Whether the shown variant can be bought, by the stock useFreshVariants reads. */
export function useProductStock(product: StockProduct): ProductStock {
  const variants = useFreshVariants(product)
  return getProductStock({ variantId: product.variantId, variants })
}

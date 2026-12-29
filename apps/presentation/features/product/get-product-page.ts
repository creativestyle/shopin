import 'server-only'
import { cache } from 'react'
import { getLocale } from 'next-intl/server'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import {
  PRODUCT_PAGE_REVALIDATE_SECONDS,
  urlPrefixToRfc,
} from '@config/constants'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import {
  getBffCacheOptions,
  productPageTag,
  type BffCacheOptions,
} from '@/lib/bff/bff-cache-options'
import { ProductService } from './lib/product-service'

export const getProductPage = cache(
  async (
    slug: string,
    variantId?: string,
    isDraft = false
  ): Promise<ProductPageResponse> => {
    const bffFetch = await createBffFetchServer({ isDraft })
    // Cached only when an order can expire it (/api/revalidate/products), so its stock is never older than the order
    const cacheOptions: BffCacheOptions = process.env
      .STOREFRONT_REVALIDATE_SECRET
      ? getBffCacheOptions(PRODUCT_PAGE_REVALIDATE_SECONDS, {
          isDraft,
          tags: [productPageTag(urlPrefixToRfc(await getLocale()), slug)],
        })
      : { cache: 'no-store' }
    const productService = new ProductService(bffFetch)
    return productService.getProductPage(slug, cacheOptions, variantId)
  }
)

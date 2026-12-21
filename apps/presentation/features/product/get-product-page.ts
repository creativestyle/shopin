import { cache } from 'react'
import { getLocale } from 'next-intl/server'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import {
  PRODUCT_PAGE_REVALIDATE_SECONDS,
  urlPrefixToRfc,
} from '@config/constants'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { getBffCacheOptions, productPageTag } from '@/lib/bff/bff-cache-options'
import { ProductService } from './lib/product-service'

export const getProductPage = cache(
  async (
    slug: string,
    variantId?: string,
    isDraft = false
  ): Promise<ProductPageResponse> => {
    const bffFetch = await createBffFetchServer({ isDraft })
    const cacheOptions = getBffCacheOptions(PRODUCT_PAGE_REVALIDATE_SECONDS, {
      isDraft,
      // Expired after an order of the product, so its stock is never older than the order
      tags: [productPageTag(urlPrefixToRfc(await getLocale()), slug)],
    })
    const productService = new ProductService(bffFetch)
    return productService.getProductPage(slug, cacheOptions, variantId)
  }
)

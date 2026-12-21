import { rfcToUrlPrefix } from '@config/constants'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { ProductService } from './lib/product-service'

/** The product's slug per locale (RFC 5646), read from the BFF now (never cached), by its slug in `locale`. */
export async function getProductSlugsByLocale(
  slug: string,
  locale: string
): Promise<Record<string, string>> {
  const products = new ProductService(
    await createBffFetchServer({ locale: rfcToUrlPrefix(locale) })
  )
  const { product } = await products.getProductPage(slug, {
    cache: 'no-store',
  })
  return { ...product.slugByLocale, [locale]: slug }
}

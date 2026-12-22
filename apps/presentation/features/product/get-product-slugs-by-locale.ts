import { listLocales, rfcToUrlPrefix } from '@config/constants'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { ProductService } from './lib/product-service'

/** Slugs per shop locale (RFC 5646). */
export type SlugsByLocale = Record<string, string[]>

/** Per shop locale, the slug `sent` has for it, else `slug`: a locale it lacks keeps the slug. */
export function sentSlugsByLocale(
  slug: string,
  sent: Record<string, string> = {}
): SlugsByLocale {
  return Object.fromEntries(
    listLocales().map(({ language }) => [language, [sent[language] ?? slug]])
  )
}

/**
 * The product's slugs per shop locale: `sentSlugsByLocale`, plus the product's own slug per locale (a tailored one),
 * read from the BFF now (never cached) by its slug in `locale`. Throws when the read fails.
 */
export async function getProductSlugsByLocale(
  slug: string,
  locale: string,
  sent: Record<string, string> = {}
): Promise<SlugsByLocale> {
  const products = new ProductService(
    await createBffFetchServer({ locale: rfcToUrlPrefix(locale) })
  )
  const { product } = await products.getProductPage(slug, {
    cache: 'no-store',
  })
  return Object.fromEntries(
    Object.entries(sentSlugsByLocale(slug, sent)).map(([each, slugs]) => {
      const own = product.slugByLocale?.[each]
      return [each, [...new Set(own ? [...slugs, own] : slugs)]]
    })
  )
}

import { NextResponse, type NextRequest } from 'next/server'
import { revalidateTag } from 'next/cache'
import { z } from 'zod'
import { I18N_CONFIG } from '@config/constants'
import { timingSafeEqualSecrets } from '@core/draft-token'
import { ProductSlugSchema } from '@core/contracts/product/product-page'
import { productPageTag } from '@/lib/bff/bff-cache-options'
import {
  getProductSlugsByLocale,
  sentSlugsByLocale,
  type SlugsByLocale,
} from '@/features/product/get-product-slugs-by-locale'
import { HttpError } from '@/lib/error-utils'
import { logger } from '@/lib/logger'

/** The BFF's call after an order: each ordered product's slug per shop locale (RFC 5646). */
const BodySchema = z.object({
  products: z
    .array(
      z.object({
        slugByLocale: z
          .partialRecord(
            z.enum(I18N_CONFIG.supportedLocales),
            ProductSlugSchema
          )
          .refine((slugs) => Object.keys(slugs).length > 0),
      })
    )
    .min(1)
    .max(100),
})

/**
 * Expires the cached product pages of the ordered products in every locale, so a page opened after an order never
 * shows stock from before it: the slugs the BFF sent, and each product's own slugs per locale read from the BFF,
 * uncached. A read that fails other than with a 404 answers 503 once the rest is expired, so the BFF tries again. Not
 * served without STOREFRONT_REVALIDATE_SECRET.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.STOREFRONT_REVALIDATE_SECRET
  if (!secret) {
    return new NextResponse('Not found', { status: 404 })
  }
  if (
    !timingSafeEqualSecrets(
      request.headers.get('authorization'),
      `Bearer ${secret}`
    )
  ) {
    return new NextResponse('Unauthorized', { status: 401 })
  }
  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return new NextResponse('Bad request', { status: 400 })
  }
  const tags = new Set<string>()
  const expire = (slugsByLocale: SlugsByLocale) => {
    for (const [locale, slugs] of Object.entries(slugsByLocale)) {
      for (const slug of slugs) {
        tags.add(productPageTag(locale, slug))
      }
    }
  }
  let unread = false
  await Promise.all(
    body.data.products.flatMap(({ slugByLocale }) => {
      const sent = slugByLocale as Record<string, string>
      return Object.entries(sent).map(async ([locale, slug]) => {
        expire(sentSlugsByLocale(slug, sent))
        try {
          expire(await getProductSlugsByLocale(slug, locale, sent))
        } catch (error) {
          // Gone from this locale's store: nothing more to expire there
          if (HttpError.hasStatusCode(error, 404)) {
            return
          }
          unread = true
          logger.warn(
            {
              slug,
              locale,
              error: error instanceof Error ? error.message : String(error),
            },
            'Product slugs not read: the BFF is asked to try again'
          )
        }
      })
    })
  )
  for (const tag of tags) {
    revalidateTag(tag, { expire: 0 })
  }
  return new NextResponse(null, { status: unread ? 503 : 204 })
}

import { timingSafeEqual } from 'crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { revalidateTag } from 'next/cache'
import { z } from 'zod'
import { ProductSlugSchema } from '@core/contracts/product/product-page'
import { productPageTag } from '@/lib/bff/bff-cache-options'
import { getProductSlugsByLocale } from '@/features/product/get-product-slugs-by-locale'
import { logger } from '@/lib/logger'

/** The BFF's call after an order: the ordered products' slugs in the order's locale. */
const BodySchema = z.object({
  locale: z.string().min(1).max(35),
  slugs: z.array(ProductSlugSchema).min(1).max(100),
})

/** Whether the request carries the secret the BFF shares (STOREFRONT_REVALIDATE_SECRET). */
function authorized(request: NextRequest, secret: string) {
  const given = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * Expires the cached product pages of the ordered products in every locale, so a page opened after an order never
 * shows stock from before it. Each product's slugs per locale are read from the BFF, uncached. Not served without
 * STOREFRONT_REVALIDATE_SECRET.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.STOREFRONT_REVALIDATE_SECRET
  if (!secret) {
    return new NextResponse('Not found', { status: 404 })
  }
  if (!authorized(request, secret)) {
    return new NextResponse('Unauthorized', { status: 401 })
  }
  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return new NextResponse('Bad request', { status: 400 })
  }
  const { locale, slugs } = body.data
  await Promise.all(
    slugs.map(async (slug) => {
      const slugByLocale = await getProductSlugsByLocale(slug, locale).catch(
        (error: unknown) => {
          // Gone or unreadable: its page in this locale still expires
          logger.warn(
            {
              slug,
              locale,
              error: error instanceof Error ? error.message : String(error),
            },
            'Product slugs not read'
          )
          return { [locale]: slug }
        }
      )
      for (const [each, eachSlug] of Object.entries(slugByLocale)) {
        revalidateTag(productPageTag(each, eachSlug), { expire: 0 })
      }
    })
  )
  return new NextResponse(null, { status: 204 })
}

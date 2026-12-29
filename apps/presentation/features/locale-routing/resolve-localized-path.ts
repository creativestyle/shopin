'use server'

import { cookies } from 'next/headers'
import { z } from 'zod'
import {
  buildCategoryPath,
  buildProductPath,
  getCategorySlugFromPath,
  getProductSlugFromPath,
  listLocales,
  PREVIEW_TOKEN_COOKIE,
  stripLocalePrefix,
  urlPrefixToRfc,
} from '@config/constants'
import { isPreviewTokenValid } from '@/lib/draft-mode'
import { isAppRouteSegment } from '@/lib/app-route-segments'
import { getProductPage } from '@/features/product/get-product-page'
import { getProductCollectionPage } from '@/features/productCollection/get-product-collection-page'
import { getContentPage } from '@/features/content/get-content-page'
import { isHomepageSlug } from '@/features/content/homepage-slug'
import { runWithRequestVariantFromSegment } from '@/lib/request-context/variant'
import { isVariantSegment } from '@/lib/variant/variant-key'
import { isSafeRelativePath } from '@/lib/safe-relative-path'

const PREVIEW_PREFIX = '/preview'

// A query, a hash, an encoded slash or backslash, or a `.` or `..` segment: a browser's pathname has none, and in a
// slug they would send the server's read to another BFF route
const NOT_A_PAGE_PATH = /[?#]|%2f|%5c|\/(\.|%2e){1,2}(\/|$)/i

/** Anyone can call the action with anything. */
const InputSchema = z.object({
  path: z
    .string()
    .max(2048)
    .refine((path) => isSafeRelativePath(path) && !NOT_A_PAGE_PATH.test(path)),
  targetUrlPrefix: z
    .string()
    .refine((prefix) => listLocales().some((l) => l.urlPrefix === prefix)),
  variantSegment: z.string().nullable(),
})

function stripPreviewPrefix(rest: string): string | null {
  if (rest === PREVIEW_PREFIX || rest.startsWith(`${PREVIEW_PREFIX}/`)) {
    return rest.slice(PREVIEW_PREFIX.length)
  }
  return null
}

async function hasValidPreviewCookie(): Promise<boolean> {
  return isPreviewTokenValid((await cookies()).get(PREVIEW_TOKEN_COOKIE)?.value)
}

async function resolveTargetPath(
  rest: string,
  targetRfc: string,
  isDraft: boolean
): Promise<string | null> {
  if (rest === '' || rest === '/') {
    return ''
  }

  const productSlug = getProductSlugFromPath(rest)
  if (productSlug !== null) {
    const data = await getProductPage(productSlug)
    const slug = data.product.slugByLocale?.[targetRfc]
    return slug ? buildProductPath(slug) : null
  }

  const categorySlug = getCategorySlugFromPath(rest)
  if (categorySlug !== null) {
    const data = await getProductCollectionPage(categorySlug)
    const slug = data.slugByLocale?.[targetRfc]
    return slug ? buildCategoryPath(slug) : null
  }

  const data = await getContentPage(rest.slice(1), isDraft)
  const slug = data.slugByLocale?.[targetRfc]
  if (!slug) {
    return null
  }
  return isHomepageSlug(slug) ? '' : `/${slug}`
}

/** Server Action, for no shopper: it reads public pages and an editor's preview cookie, so it checks no session. */
export async function resolveLocalizedPath(
  input: z.infer<typeof InputSchema>
): Promise<string> {
  const parsed = InputSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error('Invalid input')
  }
  const { path, targetUrlPrefix, variantSegment } = parsed.data
  const localeRest = stripLocalePrefix(path)
  // Explicit /preview URLs: resolve the slug without the segment, then re-add it
  const previewRest = stripPreviewPrefix(localeRest)
  const isPreview = previewRest !== null
  const rest = previewRest ?? localeRest
  const prefix = `/${targetUrlPrefix}${isPreview ? PREVIEW_PREFIX : ''}`
  const targetRfc = urlPrefixToRfc(targetUrlPrefix)
  const fallback = `${prefix}${rest}`

  if (variantSegment !== null && !isVariantSegment(variantSegment)) {
    return fallback
  }

  const resolve = async () => {
    try {
      // Draft sessions show clean URLs, so the cookie decides; app routes stay live as in the proxy
      const isDraft =
        !isAppRouteSegment(rest.split('/')[1]) &&
        (await hasValidPreviewCookie())
      const targetPath = await resolveTargetPath(rest, targetRfc, isDraft)
      return targetPath !== null ? `${prefix}${targetPath}` : fallback
    } catch {
      return fallback
    }
  }

  return variantSegment
    ? runWithRequestVariantFromSegment(variantSegment, resolve)
    : resolve()
}

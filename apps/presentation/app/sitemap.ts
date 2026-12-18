import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { unstable_cache } from 'next/cache'
import { SITEMAP_REVALIDATE_SECONDS } from '@config/constants'
import { BFF_DATA_CACHE_TAG } from '@/lib/bff/bff-cache-options'
import { getSiteUrls, resolveSiteIndex } from '@/lib/site-url'
import { logger } from '@/lib/logger'
import { getSitemapEntries } from '@/features/seo/get-sitemap-entries'

/**
 * The URLs of the site the sitemap is requested on. The proxy's matcher skips `.xml`, so this route resolves the
 * site from the request itself. Rendered per request; the entries are cached per site URL (the argument is part of
 * the key) for SITEMAP_REVALIDATE_SECONDS. Its collectors fail soft: an unreachable BFF yields a smaller sitemap.
 */
const getCachedSitemapEntries = unstable_cache(
  getSitemapEntries,
  ['sitemap-entries'],
  { revalidate: SITEMAP_REVALIDATE_SECONDS, tags: [BFF_DATA_CACHE_TAG] }
)

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const requestHeaders = await headers()
  const baseUrl =
    getSiteUrls()[
      resolveSiteIndex(
        requestHeaders.get('host'),
        requestHeaders.get('x-forwarded-host')
      )
    ]
  if (!baseUrl) {
    logger.error(
      'Neither SITE_URLS nor FRONTEND_URL is set — serving an empty sitemap (absolute URLs required).'
    )
    return []
  }

  return getCachedSitemapEntries(baseUrl)
}

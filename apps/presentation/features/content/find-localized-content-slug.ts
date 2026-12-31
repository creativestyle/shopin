import { cache } from 'react'
import { listLocales, urlPrefixToRfc } from '@config/constants'
import { markDegraded } from '@core/logger-config/request-record'
import { getBffCacheOptions } from '@/lib/bff/bff-cache-options'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { isRetryableError } from '@/lib/error-translation-keys'
import { ContentService } from './lib/content-service'

async function findInLocale(
  slug: string,
  sourceUrlPrefix: string,
  targetRfc: string
): Promise<string | null> {
  try {
    const bffFetch = await createBffFetchServer({ locale: sourceUrlPrefix })
    const page = await new ContentService(bffFetch).getContentPage(
      slug,
      getBffCacheOptions()
    )
    const localized = page.slugByLocale?.[targetRfc]
    return localized && localized !== slug ? localized : null
  } catch (error) {
    if (isRetryableError(error)) {
      markDegraded()
    }
    return null
  }
}

/** The target locale's slug of a CMS page found by another locale's slug (`about` → `ueber-uns`), or null. */
export const findLocalizedContentSlug = cache(
  async (slug: string, targetUrlPrefix: string): Promise<string | null> => {
    const targetRfc = urlPrefixToRfc(targetUrlPrefix)
    const results = await Promise.all(
      listLocales()
        .filter((l) => l.urlPrefix !== targetUrlPrefix)
        .map((l) => findInLocale(slug, l.urlPrefix, targetRfc))
    )
    return results.find((s) => s !== null) ?? null
  }
)

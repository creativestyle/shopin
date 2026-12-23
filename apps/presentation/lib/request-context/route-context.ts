import { setRequestLocale } from 'next-intl/server'
import { setRequestVariantFromSegment } from './variant'
import { setRequestSiteFromSegment } from './site'
import { isVariantSegment } from '@/lib/variant/variant-key'

/**
 * Per-render context initialiser for every [variant]/[locale] page & layout.
 *
 * MUST be called by each server segment. Under ISR a segment renders
 * independently of its (possibly cached) parent layout, so children cannot
 * rely on the layout having already run. Setting both locale and variant here
 * keeps them in sync — neither can be set without the other.
 *
 * ISR-safe: reads only from route params, never from headers()/cookies().
 *
 * Sets:
 *  - next-intl locale   (enables getTranslations(), getMessages(), etc.)
 *  - request variant    (server BFF fetches hit the selected data source)
 *  - request site       (canonical, hreflang and JSON-LD use this host's SITE_URLS entry)
 *
 * No-ops silently when variant is not a valid ~-prefixed key — it may be a
 * dot-prefixed path (/.well-known/…) or any other non-variant segment that bypassed
 * the middleware matcher. Routing decisions (notFound()) belong in the layout, not
 * here; this function must never interfere with paths it does not own.
 *
 * Returns whether it set the context. Without it a cached page must read nothing
 * locale-bound: next-intl would fall back to the request's headers.
 */
export function initRouteContext({
  variant,
  locale,
}: {
  variant: string
  locale: string
}): boolean {
  if (!isVariantSegment(variant)) {
    return false
  }
  setRequestLocale(locale)
  setRequestVariantFromSegment(variant)
  setRequestSiteFromSegment(variant)
  return true
}

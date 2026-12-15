import { cache } from 'react'
import { getSiteUrls } from '@/lib/site-url'
import { siteIndexOf } from '@/lib/variant/variant-key'

const getHolder = cache((): { index: number } => ({ index: 0 }))

/** Stores the site index the proxy put on the variant segment (see initRouteContext). */
export function setRequestSiteFromSegment(segment: string): void {
  getHolder().index = siteIndexOf(segment)
}

/**
 * This request's site URL (origin plus base path), or undefined when no site is configured. Missing settings never
 * throw: callers build metadata inside a try/catch. An invalid SITE_URLS throws, but the proxy has refused it first.
 */
export function tryGetSiteBaseUrl(): string | undefined {
  return getSiteUrls()[getHolder().index]
}

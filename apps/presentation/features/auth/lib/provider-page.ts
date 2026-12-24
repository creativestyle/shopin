'use client'

import { getBffClientUrl } from '@/lib/bff/core/bff-utils-client'

/** Where `url` from the BFF's social sign-in start leads: absolute, or a path relative to the BFF's own URL. */
export function providerPageUrl(url: string): string {
  const bff = new URL(`${getBffClientUrl()}/`, window.location.href)
  return new URL(url, bff).href
}

/** Sends the shopper to a social provider's page. */
export function openProviderPage(url: string): void {
  window.location.assign(providerPageUrl(url))
}

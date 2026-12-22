/**
 * Cookies every journey context starts with: the consent banner and the demo
 * notice are answered, and the storefront uses a demo run's selection.
 */

import type { BrowserContext } from '@playwright/test'

type StorageState = {
  cookies: {
    name: string
    value: string
    domain: string
    path: string
    expires: number
    httpOnly: boolean
    secure: boolean
    sameSite: 'Lax'
  }[]
  origins: []
}

function consentCookieValue(analytics = false) {
  return encodeURIComponent(
    JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      categories: { analytics, marketing: false },
    })
  )
}

/** The demo's analytics tag keeps its id in this cookie and clears it once the page decided the tag may not run. */
export const ANALYTICS_ID_COOKIE = '_analytics_id'

/** The event the demo's analytics tag pushes to the data layer when it runs. */
export const ANALYTICS_EVENT = 'analytics_consent_granted'

/**
 * Stores analytics consent and an earlier analytics id in `context`: the page then either runs the analytics tag
 * or clears the id (the sign that it decided not to).
 */
export async function consentToAnalytics(
  context: BrowserContext,
  storefrontUrl: string
) {
  const url = new URL(storefrontUrl).origin
  await context.addCookies([
    { name: 'cookie_consent', value: consentCookieValue(true), url },
    { name: ANALYTICS_ID_COOKIE, value: 'earlier-visit', url },
  ])
}

export function journeyStorageState(
  storefrontUrl: string,
  /** A demo visitor's selection (the integrations cookie the /setup page sets) */
  selection?: string
): StorageState {
  const domain = new URL(storefrontUrl).hostname
  const cookie = (name: string, value: string) => ({
    name,
    value,
    domain,
    path: '/',
    expires: -1,
    httpOnly: false,
    secure: false,
    sameSite: 'Lax' as const,
  })

  return {
    cookies: [
      cookie('cookie_consent', consentCookieValue()),
      cookie('demo-disclaimer-acknowledged', 'true'),
      ...(selection ? [cookie('integrations', selection)] : []),
    ],
    origins: [],
  }
}

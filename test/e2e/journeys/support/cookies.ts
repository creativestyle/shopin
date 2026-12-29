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

/** The demo's tracking tag per consent category: the cookie it keeps its id in and the event it pushes when it runs. */
export const TRACKING_TAGS = {
  analytics: { cookie: ANALYTICS_ID_COOKIE, event: ANALYTICS_EVENT },
  marketing: { cookie: '_mkt_id', event: 'marketing_consent_granted' },
}

export type ConsentCategory = keyof typeof TRACKING_TAGS

/** All a page may store without consent, as storedNames() names it. A new name goes into SECURITY.md as well. */
export const STORED_WITHOUT_CONSENT = [
  // The page's language, when it is not the browser's
  'cookie NEXT_LOCALE',
  // A random id per tab that ties the shopper's requests to log lines
  'sessionStorage correlationId',
]

/** All a page may store once a visit from firstVisitStorageState() allowed only essential cookies. */
export const STORED_WITH_ESSENTIAL_ONLY = [
  ...STORED_WITHOUT_CONSENT,
  'cookie cookie_consent',
  'cookie demo-disclaimer-acknowledged',
]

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

/** journeyStorageState() with the consent banner still to answer; the demo notice, which would open after it, is answered. */
export function firstVisitStorageState(storefrontUrl: string): StorageState {
  const { cookies, origins } = journeyStorageState(storefrontUrl)
  return {
    cookies: cookies.filter(({ name }) => name !== 'cookie_consent'),
    origins,
  }
}

/**
 * The sitemap of the platform storefront: reading it, and the footer links it
 * collects its content pages from.
 */

import { expect, type APIRequestContext } from '@playwright/test'
import { MOCK_BFF_BASE } from '../config'
import { revalidateBffCache } from './index'
import { SIGN_IN_PAGES } from './sign-in'

/** Paths the sitemap must leave out. Written out, not read from the storefront's own list: a path dropped there fails the test. */
const NON_INDEXABLE_PATHS = [
  ...SIGN_IN_PAGES,
  '/api/draft/exit',
  '/cart',
  '/checkout',
  '/checkout/billing',
  '/demo/payment/e2e',
  '/preview/about-us',
  '/search',
  '/setup',
  '/wishlist',
]

/** What the sitemap lists per language with SITEMAP_FOOTER: home, the navigation's category, its products and the footer's page. */
export const INDEXABLE_PATHS = [
  '/',
  '/about-us',
  '/c/probe-var-nav-dest',
  '/p/probe-var-nav-dest-item-1',
  '/p/probe-var-nav-dest-item-2',
]

/** A footer linking one page to index, every non-indexable path, a page marked noindex and another host. */
export const SITEMAP_FOOTER = {
  sections: [
    {
      title: 'Service',
      links: [
        { label: 'About us', url: '/en/about-us' },
        ...NON_INDEXABLE_PATHS.map((path) => ({
          label: path,
          url: `/en${path}`,
        })),
      ],
    },
  ],
  legalLinks: [
    { label: 'Not indexed', url: '/en/not-indexed', noIndex: true },
    // A path of its own: at a listed one, a missing host check would go unnoticed
    { label: 'Other host', url: 'https://other.example/other-host' },
  ],
}

/** Makes the mock BFF serve `footer` (without one, its own fixture again) and expires what the storefront cached of it. */
export async function serveFooter(footer?: object) {
  const res = await fetch(
    `${MOCK_BFF_BASE}/__footer`,
    footer
      ? { method: 'PUT', body: JSON.stringify(footer) }
      : { method: 'DELETE' }
  )
  expect(res.ok, 'mock BFF footer').toBe(true)
  await revalidateBffCache()
}

/** The URLs `/sitemap.xml` lists on `site`, sorted. */
export async function sitemapUrls(
  request: APIRequestContext,
  site: string
): Promise<string[]> {
  const response = await request.get(`${site}/sitemap.xml`)
  expect(response.status(), `${site}/sitemap.xml`).toBe(200)
  expect(response.headers()['content-type']).toContain('xml')
  return [...(await response.text()).matchAll(/<loc>([^<]*)<\/loc>/g)]
    .map(([, url]) => url)
    .sort()
}

/**
 * Shared helpers for e2e specs.
 *
 * mintPreviewToken()      — generates a signed token matching the app's validation logic.
 *                           Uses the same HMAC-SHA256(exp, secret) format as @core/draft-token
 *                           without importing that package, keeping the e2e workspace standalone.
 *
 * setPreviewCookie()      — gives the browser a preview token cookie, valid or not.
 *
 * previewCookies()        — names the preview session's cookies the browser holds.
 *
 * setIntegrationsCookie() — writes the integrations cookie the same way the demo's /setup switcher does.
 *
 * resetRequests()         — clears the mock BFF's recorded request list.
 *
 * getRecordedRequests()   — fetches the full recorded request list from mock BFF.
 *
 * requestsFor()           — filters recorded requests to a path prefix.
 */

import { createHmac } from 'node:crypto'
import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { PREVIEW_ACTIVE_COOKIE, PREVIEW_TOKEN_COOKIE } from '@config/constants'
import { APP_BASE, APP_PORT, MOCK_BFF_BASE, E2E_DRAFT_SECRET } from '../config'
import { CONTENT_PAGES } from '../mock-bff/fixtures'
import type { RecordedRequest } from '../mock-bff/server'

// ─── Preview token helpers ────────────────────────────────────────────────────

/**
 * Mints a preview token the presentation app accepts; an expired one with a negative `maxAgeSec`.
 * Mirrors the createDraftToken() logic from @core/draft-token.
 */
export function mintPreviewToken(
  secret = E2E_DRAFT_SECRET,
  maxAgeSec = 3600
): string {
  const exp = String(Math.floor(Date.now() / 1000) + maxAgeSec)
  const sig = createHmac('sha256', secret).update(exp).digest('base64url')
  return `${exp}.${sig}`
}

// ─── Cookie helpers ───────────────────────────────────────────────────────────

/** Gives the browser a preview token cookie holding `token`, which may be stale or forged. */
export async function setPreviewCookie(context: BrowserContext, token: string) {
  await context.addCookies([
    {
      name: PREVIEW_TOKEN_COOKIE,
      value: token,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
}

/** The names of the preview session's cookies the browser holds: none, the token, its marker or both. */
export async function previewCookies(
  context: BrowserContext
): Promise<string[]> {
  return (await context.cookies())
    .map(({ name }) => name)
    .filter((name) =>
      [PREVIEW_TOKEN_COOKIE, PREVIEW_ACTIVE_COOKIE].includes(name)
    )
}

/** Writes the integrations cookie in exactly the same format as the demo's /setup switcher (an encoded selection). */
export async function setIntegrationsCookie(
  context: BrowserContext,
  value: string,
  domain = 'localhost'
) {
  await context.addCookies([
    {
      name: 'integrations',
      value,
      domain,
      path: '/',
      sameSite: 'Lax',
    },
  ])
}

// ─── Mock BFF inspection helpers ─────────────────────────────────────────────

/** Clears the recorded requests list. Call in beforeEach. */
export async function resetRequests() {
  const res = await fetch(`${MOCK_BFF_BASE}/__requests`, { method: 'DELETE' })
  if (!res.ok) {
    throw new Error(`resetRequests: ${res.status}`)
  }
}

/** Returns all requests recorded since the last reset. */
export async function getRecordedRequests(): Promise<RecordedRequest[]> {
  const res = await fetch(`${MOCK_BFF_BASE}/__requests`)
  if (!res.ok) {
    throw new Error(`getRecordedRequests: ${res.status}`)
  }
  return res.json() as Promise<RecordedRequest[]>
}

/**
 * Returns recorded requests whose path starts with the given prefix.
 * Useful for asserting BFF calls for a specific resource, e.g.:
 *   requestsFor('/product/slug/blue-shirt')
 */
export async function requestsFor(
  pathPrefix: string
): Promise<RecordedRequest[]> {
  const all = await getRecordedRequests()
  return all.filter((r) => r.path.startsWith(pathPrefix))
}

/**
 * Waits until at least one BFF request matching the path prefix has been
 * recorded, then resolves with the matching requests.
 */
export async function waitForBffRequest(
  _page: Page,
  pathPrefix: string,
  timeoutMs = 5000
): Promise<RecordedRequest[]> {
  let hits: RecordedRequest[] = []
  await expect
    .poll(async () => (hits = await requestsFor(pathPrefix)).length, {
      message: `waitForBffRequest: no request for "${pathPrefix}"`,
      timeout: timeoutMs,
    })
    .toBeGreaterThan(0)
  return hits
}

// ─── ISR cache helpers ────────────────────────────────────────────────────────

/**
 * Flushes the Next.js in-memory Data Cache for all ISR BFF fetches by calling
 * the /api/e2e/revalidate endpoint (revalidateTag). Safe to call from beforeAll
 * in any spec — it is a no-op when the server is not in E2E_TEST mode.
 *
 * globalSetup calls this once at Playwright startup; specs with ISR assertions
 * call it again via beforeAll so reruns in UI mode (where globalSetup is NOT
 * re-executed) also get a cold cache.
 */
export async function revalidateBffCache(): Promise<void> {
  const res = await fetch(`http://127.0.0.1:${APP_PORT}/api/e2e/revalidate`)
  if (!res.ok) {
    throw new Error(`revalidateBffCache: ${res.status} ${await res.text()}`)
  }
}

// ─── Preview URL builder ──────────────────────────────────────────────────────

/**
 * Builds the URL the test should navigate to for a preview page, using the
 * HTTP path (i.e. __pt URL param — always on localhost which is HTTP).
 *
 * /api/draft handles: secret validation, slug normalisation, 307 redirect,
 * and __pt injection.  For direct preview page access in tests that bypass
 * /api/draft, use buildDirectPreviewUrl() below.
 */
export function buildDraftApiUrl(
  secret: string,
  slug: string,
  locale: string,
  baseUrl = APP_BASE
): string {
  const url = new URL('/api/draft', baseUrl)
  url.searchParams.set('secret', secret)
  url.searchParams.set('slug', slug)
  url.searchParams.set('locale', locale)
  return url.toString()
}

/**
 * Builds a direct /preview/... URL with ?__pt= for tests that don't go through
 * /api/draft (e.g. the iframe test, or when manually minting a token).
 *
 * For the default locale (en) the preview path is /preview/<slug>?__pt=<token>
 * (no locale prefix, matching localePrefix: 'as-needed').
 * For other locales: /<locale>/preview/<slug>?__pt=<token>.
 */
export function buildDirectPreviewUrl(
  slug: string,
  locale: 'en' | 'de',
  token: string,
  baseUrl = APP_BASE
): string {
  const path =
    locale === 'en' ? `/preview/${slug}` : `/${locale}/preview/${slug}`
  const url = new URL(path, baseUrl)
  url.searchParams.set('__pt', token)
  return url.toString()
}

/** A content page of the mock BFF in the default language: its preview and its published page. */
export const CONTENT_PAGE = {
  slug: 'about-us',
  previewPath: '/preview/about-us',
  publishedPath: '/about-us',
}

/** The heading of the content page `slug` as published; its draft has another title. */
export const publishedHeading = (page: Page, slug: string) =>
  page.getByRole('heading', {
    level: 1,
    name: CONTENT_PAGES[slug].pageTitle,
    exact: true,
  })

/** Who may frame the page at `url`, which must render (2xx): its Content-Security-Policy header (undefined without one). */
export async function framingPolicyOf(
  request: APIRequestContext,
  url: string
): Promise<string | undefined> {
  const response = await request.get(url, { maxRedirects: 0 })
  expect(response.ok(), `${url} answered ${response.status()}`).toBe(true)
  return response.headers()['content-security-policy']
}

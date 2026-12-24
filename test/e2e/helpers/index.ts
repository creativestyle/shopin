/**
 * Shared helpers for e2e specs.
 *
 * mintPreviewToken()      — generates a signed token matching the app's validation logic.
 *                           Uses the same HMAC-SHA256(exp, secret) format as @core/draft-token
 *                           without importing that package, keeping the e2e workspace standalone.
 *
 * setIntegrationsCookie() — writes the integrations cookie the same way the demo's /setup switcher does.
 *
 * resetRequests()         — clears the mock BFF's recorded request list.
 *
 * getRecordedRequests()   — fetches the full recorded request list from mock BFF.
 *
 * requestsFor()           — filters recorded requests to a path prefix.
 *
 * publishContentEdit()    — publishes a content page or a change to one in the mock BFF, as a CMS publish does.
 *
 * unpublishContentPage()  — unpublishes a content page in the mock BFF.
 *
 * failBff() / endBffFailure() — makes the mock BFF answer every request with an error status, and stops it.
 *
 * routeCacheStatus()      — how the storefront answered from its page cache.
 *
 * searchEngineHints()     — the page's robots directive and canonical address.
 */

import { createHmac } from 'node:crypto'
import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Response,
} from '@playwright/test'
import { APP_BASE, APP_PORT, MOCK_BFF_BASE, E2E_DRAFT_SECRET } from '../config'
import type { RecordedRequest } from '../mock-bff/server'

// ─── Preview token helpers ────────────────────────────────────────────────────

/**
 * Mints a valid preview token accepted by the presentation app.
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

/** Publishes `fields` over the live content page `slug` in the mock BFF (a new page for a slug it has none for), as an editor's CMS publish would. */
export async function publishContentEdit(
  slug: string,
  fields: Record<string, unknown>
) {
  const res = await fetch(
    `${MOCK_BFF_BASE}/__content/${encodeURIComponent(slug)}`,
    { method: 'PUT', body: JSON.stringify(fields) }
  )
  if (!res.ok) {
    throw new Error(`publishContentEdit: ${res.status}`)
  }
}

/** Unpublishes the live content page `slug` in the mock BFF, as an editor's CMS unpublish would: it answers 404 from then on. */
export async function unpublishContentPage(slug: string) {
  const res = await fetch(
    `${MOCK_BFF_BASE}/__content/${encodeURIComponent(slug)}`,
    { method: 'DELETE' }
  )
  if (!res.ok) {
    throw new Error(`unpublishContentPage: ${res.status}`)
  }
}

/** Makes the mock BFF answer every request with `status`, as a failing BFF does, until endBffFailure(). */
export async function failBff(status: number) {
  const res = await fetch(`${MOCK_BFF_BASE}/__fail`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  })
  if (!res.ok) {
    throw new Error(`failBff: ${res.status}`)
  }
}

/** Ends failBff(): the mock BFF answers again. */
export async function endBffFailure() {
  const res = await fetch(`${MOCK_BFF_BASE}/__fail`, { method: 'DELETE' })
  if (!res.ok) {
    throw new Error(`endBffFailure: ${res.status}`)
  }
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

/**
 * How the storefront answered from its page cache: `HIT` (cached HTML), `STALE` (cached HTML past its revalidate
 * period, regenerated in the background), `MISS` (rendered and cached), undefined for a page rendered per request.
 */
export function routeCacheStatus(
  response: Response | null
): string | undefined {
  return response?.headers()['x-nextjs-cache']
}

/** What the page tells search engines: its robots directive and canonical address (null where it sets none). */
export async function searchEngineHints(
  page: Page
): Promise<{ robots: string | null; canonical: string | null }> {
  return {
    robots: await page
      .locator('head meta[name="robots"]')
      .getAttribute('content', { timeout: 1_000 })
      .catch(() => null),
    canonical: await page
      .locator('head link[rel="canonical"]')
      .getAttribute('href', { timeout: 1_000 })
      .catch(() => null),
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
 * For other locales: /<locale>/preview/<slug>?__pt=<token>. An empty slug previews the homepage.
 */
export function buildDirectPreviewUrl(
  slug: string,
  locale: 'en' | 'de',
  token: string,
  baseUrl = APP_BASE
): string {
  const preview = slug ? `/preview/${slug}` : '/preview'
  const path = locale === 'en' ? preview : `/${locale}${preview}`
  const url = new URL(path, baseUrl)
  url.searchParams.set('__pt', token)
  return url.toString()
}

/** Who may frame the page at `url`, which must render (2xx): its Content-Security-Policy header (undefined without one). */
export async function framingPolicyOf(
  request: APIRequestContext,
  url: string
): Promise<string | undefined> {
  const response = await request.get(url, { maxRedirects: 0 })
  expect(response.ok(), `${url} answered ${response.status()}`).toBe(true)
  return response.headers()['content-security-policy']
}

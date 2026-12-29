/**
 * @jest-environment node
 *
 * Tests for apps/presentation/proxy.ts — the Next.js middleware that:
 *  1. Canonicalizes any variant-segment URL (308) — the [variant] segment is internal only
 *  2. Handles root / and /<locale> routing with ISR variant-key rewriting
 *  3. Routes /preview/… paths to the internal preview route (path-based detection)
 *  4. Falls through to next-intl for locale-detection redirects
 */
import { NextRequest, NextResponse } from 'next/server'
import { createDraftToken, signDraftPayload } from '@core/draft-token'

// ─── Mock: next-intl/middleware ───────────────────────────────────────────────
// createMiddleware is called at proxy module-load time and returns intlMiddleware.
// We expose the inner jest.fn() as __fn on the module so tests can configure it.
jest.mock('next-intl/middleware', () => {
  const fn = jest.fn()
  return { __esModule: true, default: jest.fn(() => fn), __fn: fn }
})

// ─── Mock: draft-mode ────────────────────────────────────────────────────────
// proxy.ts now verifies the full HMAC signature AND the exp upper bound via
// isPreviewTokenValid (Node runtime). Back the mock with the real verifyDraftToken so the
// proxy exercises genuine signature + max-age checking; tokens below are minted with the
// same secret and capped at the same max-age as the real DRAFT_COOKIE_MAX_AGE_SEC.
const mockDraftSecret = 'proxy-test-secret'
jest.mock('@/lib/draft-mode', () => {
  const { verifyDraftToken } = require('@core/draft-token')
  // Local to the factory: it runs at module-require time (before outer consts
  // initialize), so the cap value cannot reference an outer `const` without a TDZ error.
  const maxAge = 60 * 60 // 1h — mirrors DRAFT_COOKIE_MAX_AGE_SEC
  return {
    DRAFT_COOKIE_MAX_AGE_SEC: maxAge,
    isSiteHttps: jest.requireActual('@/lib/draft-mode').isSiteHttps,
    isPreviewTokenValid: (token: string | null | undefined) =>
      !!token && verifyDraftToken(token, mockDraftSecret, maxAge),
  }
})

// ─── Mock: logger-config ─────────────────────────────────────────────────────
jest.mock('@core/logger-config', () => ({
  generateCorrelationId: jest.fn(),
  isValidCorrelationId: jest.fn(),
}))

// ─── Mock: the configured CMS's preview (its allowed preview origins) ─────────
jest.mock('@/lib/integrations.generated', () => ({
  cmsPreview: {
    // wildcards, CSP separators and non-http(s) schemes are not preview origins: the proxy drops them
    origins: [
      'https://cms.example',
      '*',
      'https://*',
      'https://*.example',
      'https://evil.example; script-src *',
      'https://cms.example;sandbox',
      'https://cms.example,script-src',
      'wss://cms.example',
      // as copied from the address bar: the proxy drops the trailing slash
      'http://localhost:3002/',
    ],
    readRequest: () => ({ secret: null, slug: null, locale: null }),
  },
}))

// ─── System under test ───────────────────────────────────────────────────────
// Import AFTER mocks so the module picks up our mock for createMiddleware.
import proxy, { config as proxyConfig } from '../proxy'
import { encodeSelection } from '@core/integration-kit/core'
import { APP_ROUTE_SEGMENTS } from '@/lib/app-route-segments'

// ─── Constants (from the @/lib/variant/registry mock in jest.setup.ts) ──────────────────────────
const DEFAULT_VARIANT = '~acme_none_pages_none_acme'
const ALT_VARIANT = '~acme_finder_pages_none_acme'
const BASE = 'http://localhost'

// Preview tokens used across preview tests, minted with the real signer so they pass
// isPreviewTokenValid (HMAC + exp + max-age cap). ACTIVE/FRESH are future-dated, validly
// signed, and within the 1h cap. EXPIRED is validly signed but past-dated, so it fails the
// exp check.
const ACTIVE_PREVIEW_TOKEN = createDraftToken(mockDraftSecret, 3600)
const FRESH_URL_TOKEN = createDraftToken(mockDraftSecret, 1800)
const expiredExp = String(Math.floor(Date.now() / 1000) - 1)
const EXPIRED_PREVIEW_TOKEN = `${expiredExp}.${signDraftPayload(expiredExp, mockDraftSecret)}`

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Build a NextRequest. Cookies are set via the `cookie` header. */
function makeRequest(
  path: string,
  opts: {
    cookie?: string
    acceptLanguage?: string
    correlationId?: string
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.cookie) {
    headers['cookie'] = opts.cookie
  }
  if (opts.acceptLanguage) {
    headers['accept-language'] = opts.acceptLanguage
  }
  if (opts.correlationId) {
    headers['x-correlation-id'] = opts.correlationId
  }
  return new NextRequest(`${BASE}${path}`, { headers })
}

/** Extract the pathname from the x-middleware-rewrite header set by NextResponse.rewrite(). */
function rewritePath(response: Response): string | null {
  const raw = response.headers.get('x-middleware-rewrite')
  if (!raw) {
    return null
  }
  try {
    return new URL(raw).pathname
  } catch {
    return raw
  }
}

/** Extract the pathname from the Location header (redirects). */
function redirectPath(response: Response): string | null {
  const raw = response.headers.get('location')
  if (!raw) {
    return null
  }
  try {
    return new URL(raw).pathname
  } catch {
    return raw
  }
}

// ─── Mock accessors ──────────────────────────────────────────────────────────

function getIntlMiddlewareFn() {
  return (jest.requireMock('next-intl/middleware') as any).__fn as jest.Mock
}
function getGenerateCorrelationId() {
  return jest.requireMock('@core/logger-config')
    .generateCorrelationId as jest.Mock
}
function getIsValidCorrelationId() {
  return jest.requireMock('@core/logger-config')
    .isValidCorrelationId as jest.Mock
}

// ─── Setup / teardown ────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks()
  // Default: correlation IDs are invalid → always generate a fresh one
  getIsValidCorrelationId().mockReturnValue(false)
  getGenerateCorrelationId().mockReturnValue('gen-id')
  // Default: intl middleware returns a plain next() response (no redirect, no rewrite)
  getIntlMiddlewareFn().mockReturnValue(NextResponse.next())
})

// ─────────────────────────────────────────────────────────────────────────────
// Site per host: the site index rides on the variant segment
// ─────────────────────────────────────────────────────────────────────────────

describe('site per host', () => {
  const original = process.env.SITE_URLS
  beforeEach(() => {
    process.env.SITE_URLS = 'https://shop.example,https://other.example/demo'
  })
  afterAll(() => {
    process.env.SITE_URLS = original ?? ''
  })

  const onHost = (path: string, headers: Record<string, string>) =>
    rewritePath(proxy(makeRequest(path, { headers })))

  it('adds the index of a second listed Host', () => {
    expect(onHost('/de/foo', { host: 'other.example' })).toBe(
      `/${DEFAULT_VARIANT}~1/de/foo`
    )
  })

  it('adds nothing for the default site', () => {
    expect(onHost('/de/foo', { host: 'shop.example' })).toBe(
      `/${DEFAULT_VARIANT}/de/foo`
    )
  })

  it('uses a listed x-forwarded-host when Host is not listed', () => {
    expect(
      onHost('/de/foo', {
        'host': 'internal:3000',
        'x-forwarded-host': 'other.example',
      })
    ).toBe(`/${DEFAULT_VARIANT}~1/de/foo`)
  })

  it('lets a listed Host win over a listed x-forwarded-host', () => {
    expect(
      onHost('/de/foo', {
        'host': 'shop.example',
        'x-forwarded-host': 'other.example',
      })
    ).toBe(`/${DEFAULT_VARIANT}/de/foo`)
  })

  it.each([
    'evil.example',
    'other.example.evil.com',
    'other.example x',
    'other.example/demo',
    'https://other.example',
    'evil.example, other.example',
  ])(
    'rewrites a forged x-forwarded-host %p exactly as a request without it',
    (forged) => {
      const plain = onHost('/de/foo', { host: 'internal:3000' })
      expect(plain).toBe(`/${DEFAULT_VARIANT}/de/foo`)
      expect(
        onHost('/de/foo', {
          'host': 'internal:3000',
          'x-forwarded-host': forged,
        })
      ).toBe(plain)
    }
  )

  it('adds the site index on preview paths too', () => {
    expect(onHost('/de/preview/foo', { host: 'other.example' })).toBe(
      `/${DEFAULT_VARIANT}~1/de/preview/foo`
    )
  })

  it('fails the request naming SITE_URLS and the entry when the list is invalid', () => {
    process.env.SITE_URLS = 'https://shop.example,http://other.example'
    expect(() => proxy(makeRequest('/de/foo'))).toThrow(
      'SITE_URLS entry "http://other.example"'
    )
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Server Actions: only from the configured sites
// ─────────────────────────────────────────────────────────────────────────────

describe('Server Action origin', () => {
  const original = process.env
  let warn: jest.SpyInstance
  beforeEach(() => {
    process.env = { ...original }
    process.env.SITE_URLS =
      'https://Shop.Example:443/,https://other.example/demo'
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => {
    process.env = original
    warn.mockRestore()
  })

  const post = (headers: Record<string, string>) =>
    proxy(new NextRequest(`${BASE}/de/foo`, { method: 'POST', headers })).status
  const action = (origin?: string) =>
    post({ 'next-action': 'id', ...(origin !== undefined && { origin }) })

  it('lets every listed site through', () => {
    expect(action('https://shop.example')).toBe(200)
    expect(action('https://other.example')).toBe(200)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    'https://evil.example',
    'http://shop.example',
    'https://shop.example:8443',
    'https://shop.example.evil.example',
    'null',
    undefined,
  ])('refuses %p, naming SITE_URLS in the log', (origin) => {
    expect(action(origin)).toBe(403)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('SITE_URLS'))
  })

  it('refuses a form post without JavaScript too', () => {
    const form = { 'content-type': 'Multipart/Form-Data; boundary=x' }
    expect(post({ ...form, origin: 'https://evil.example' })).toBe(403)
    expect(post({ ...form, origin: 'https://shop.example' })).toBe(200)
  })

  it('leaves page loads and other posts alone', () => {
    const origin = 'https://evil.example'
    expect(proxy(makeRequest('/de/foo', { headers: { origin } })).status).toBe(
      200
    )
    expect(post({ origin, 'content-type': 'application/json' })).toBe(200)
  })

  it("reads FRONTEND_URL without SITE_URLS, and leaves it to Next's own check without both", () => {
    process.env.SITE_URLS = ''
    process.env.FRONTEND_URL = 'http://localhost:3000'
    expect(action('http://localhost:3000')).toBe(200)
    expect(action('https://shop.example')).toBe(403)
    process.env.FRONTEND_URL = ''
    expect(action('https://any.example')).toBe(200)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 1. Variant-segment guard — 308 canonicalisation
// ─────────────────────────────────────────────────────────────────────────────
// The [variant] segment is an internal implementation detail and must never appear
// in public URLs. Any request with a known variant segment (default or alt) is
// 308-redirected to the canonical clean path.

describe('variant-segment guard (308 canonicalisation)', () => {
  it('308 redirects the default variant segment with a trailing path', () => {
    const res = proxy(makeRequest(`/${DEFAULT_VARIANT}/en/foo`))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/en/foo')
  })

  it('308 redirects the default variant segment with no trailing path to /', () => {
    const res = proxy(makeRequest(`/${DEFAULT_VARIANT}`))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/')
  })

  it('308 redirects the alt variant segment with a trailing path', () => {
    const res = proxy(makeRequest(`/${ALT_VARIANT}/en/foo`))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/en/foo')
  })

  it('308 redirects the alt variant segment with no trailing path to /', () => {
    const res = proxy(makeRequest(`/${ALT_VARIANT}`))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/')
  })

  it.each(['%7E', '%7e'])(
    '308 redirects a first segment whose ~ is percent-encoded as %s',
    (tilde) => {
      const res = proxy(
        makeRequest(`/${tilde}${DEFAULT_VARIANT.slice(1)}~1/de/x`)
      )
      expect(res.status).toBe(308)
      expect(redirectPath(res)).toBe('/de/x')
    }
  )

  it('308 redirects an undecodable first segment instead of failing', () => {
    const res = proxy(makeRequest('/%E0%A4%A/x'))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/x')
  })

  it('does NOT redirect a percent-encoded first segment that is no ~', () => {
    expect(proxy(makeRequest('/%C3%BCber-uns')).status).not.toBe(308)
  })

  it('does NOT redirect when the first segment has no ~ prefix', () => {
    const res = proxy(makeRequest('/en/foo'))
    expect(res.status).not.toBe(308)
  })

  it('308 redirects when ~ prefix is present even if value is not in the allowed list', () => {
    // Any ~-prefixed segment is an internal marker and must never appear in public URLs.
    // hasVariantPrefix catches bogus values that isVariantSegment would miss.
    const res = proxy(makeRequest('/~bogus/en/foo'))
    expect(res.status).toBe(308)
    expect(redirectPath(res)).toBe('/en/foo')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 2. Root path routing
// ─────────────────────────────────────────────────────────────────────────────

describe('root path', () => {
  it('rewrites to /<variant>/en when accept-language matches default locale', () => {
    // Must be a rewrite, never a redirect: intlMiddleware ('as-needed') sends
    // /en back to /, so a / → /en redirect would loop infinitely.
    const res = proxy(makeRequest('/', { acceptLanguage: 'en-US' }))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en`)
  })

  it('calls intlMiddleware and returns its response when accept-language is non-default', () => {
    const intlRes = NextResponse.redirect(`${BASE}/de`)
    intlRes.headers.set('location', `${BASE}/de`)
    getIntlMiddlewareFn().mockReturnValue(intlRes)
    const res = proxy(makeRequest('/', { acceptLanguage: 'de-DE' }))
    expect(getIntlMiddlewareFn()).toHaveBeenCalled()
    expect(res.headers.get('location')).toBeTruthy()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 3. Preview path routing — path-based detection (no cookie needed)
// ─────────────────────────────────────────────────────────────────────────────
// The proxy detects preview by path shape (/preview/… or /{locale}/preview/…).
// The token is validated by the preview page, not the middleware.

describe('preview path routing — default locale', () => {
  it('rewrites /preview/slug to /<default-variant>/en/preview/slug', () => {
    const res = proxy(makeRequest('/preview/slug'))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/slug`)
  })

  it('uses default variant even when a integrations cookie is present', () => {
    const res = proxy(
      makeRequest('/preview/slug', {
        cookie: 'integrations=acme_finder_pages_none_acme',
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/slug`)
  })

  it('passes through ?__pt= from the incoming URL (HTTP dev path)', () => {
    const res = proxy(makeRequest('/preview/slug?__pt=signed-abc'))
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    const rewritten = new URL(raw)
    expect(rewritten.searchParams.get('__pt')).toBe('signed-abc')
  })

  it('establishes a draft session cookie from a valid signed URL token', () => {
    const res = proxy(makeRequest(`/preview/slug?__pt=${ACTIVE_PREVIEW_TOKEN}`))
    expect(res.cookies.get('preview_token')?.value).toBe(ACTIVE_PREVIEW_TOKEN)
  })

  it('does NOT establish a session from a structurally-invalid URL token', () => {
    // Regression guard: the preview page reads the session cookie back and, finding
    // one, runs its recovery flow — which serves the live page. An invalid preview
    // link must instead 404, so the proxy must not mint a session from a bad ?__pt=.
    const res = proxy(makeRequest('/preview/slug?__pt=not-a-real-token'))
    expect(res.cookies.get('preview_token')).toBeUndefined()
  })

  it('does NOT establish a session from a forged token (valid exp, bad signature)', () => {
    // The reviewer's case: a well-formed token with a future exp but an invalid HMAC.
    // Full signature verification in the proxy rejects it, so no cookie is minted and
    // the forged link cannot establish preview state.
    const forged = `${Math.floor(Date.now() / 1000) + 3600}.notavalidsignature`
    const res = proxy(makeRequest(`/preview/slug?__pt=${forged}`))
    expect(res.cookies.get('preview_token')).toBeUndefined()
  })

  it('does NOT establish a session from an expired URL token', () => {
    const res = proxy(
      makeRequest(`/preview/slug?__pt=${EXPIRED_PREVIEW_TOKEN}`)
    )
    expect(res.cookies.get('preview_token')).toBeUndefined()
  })

  it('does NOT establish a session from a validly-signed token whose exp exceeds the max-age cap', () => {
    // Defense-in-depth: even a correctly-signed token must not grant access beyond the
    // lifetime we ever issue. A token minted a year out (e.g. leaked, misissued, or minted
    // with an inflated TTL) is rejected by the exp upper bound, so no cookie is minted.
    const overCap = createDraftToken(mockDraftSecret, 60 * 60 * 24 * 365)
    const res = proxy(makeRequest(`/preview/slug?__pt=${overCap}`))
    expect(res.cookies.get('preview_token')).toBeUndefined()
  })

  it('injects __pt from the preview_token cookie (HTTPS production path)', () => {
    // Token must pass isPreviewTokenValid: a validly signed "${exp}.${sig}" with future exp.
    const res = proxy(
      makeRequest('/preview/slug', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    const rewritten = new URL(raw)
    expect(rewritten.searchParams.get('__pt')).toBe(ACTIVE_PREVIEW_TOKEN)
  })

  it('has no __pt param when neither URL param nor cookie is present', () => {
    const res = proxy(makeRequest('/preview/slug'))
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    const rewritten = new URL(raw)
    expect(rewritten.searchParams.get('__pt')).toBeNull()
  })

  it('calls intlMiddleware for preview paths to preserve its response headers', () => {
    proxy(makeRequest('/preview/slug'))
    expect(getIntlMiddlewareFn()).toHaveBeenCalledTimes(1)
  })
})

describe('preview path routing — explicit locale', () => {
  it('rewrites /de/preview/slug to /<default-variant>/de/preview/slug', () => {
    const res = proxy(makeRequest('/de/preview/slug'))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/de/preview/slug`)
  })

  it('calls intlMiddleware for preview paths to preserve its response headers', () => {
    proxy(makeRequest('/de/preview/slug'))
    expect(getIntlMiddlewareFn()).toHaveBeenCalledTimes(1)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 3b. Cookie-driven preview — clean /locale/... paths (isDraftActive=true)
// ─────────────────────────────────────────────────────────────────────────────
// When the user holds an active preview_token cookie and navigates to a clean
// /locale/page URL (not explicitly a /preview/ path), the proxy injects /preview/
// so they remain in draft mode during in-app navigation.
// Token must pass isPreviewTokenValid: a validly signed "${exp}.${sig}" with future exp.

describe('cookie-driven preview — clean /locale/... path (isDraftActive=true)', () => {
  it('rewrites /en/about-us to /<variant>/en/preview/about-us when draft cookie is active', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/about-us`)
  })

  it('injects the active cookie token as __pt in the rewrite URL', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    const rewritten = new URL(raw)
    expect(rewritten.searchParams.get('__pt')).toBe(ACTIVE_PREVIEW_TOKEN)
  })

  it('rewrites /de/about-us to /<variant>/de/preview/about-us when draft cookie is active', () => {
    const res = proxy(
      makeRequest('/de/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/de/preview/about-us`)
  })

  it('does NOT route to preview when the cookie token is expired', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${EXPIRED_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/about-us`)
  })

  it('does NOT route to preview for forged far-future tokens (invalid signature)', () => {
    // A far-future exp cannot smuggle a token past verification: the HMAC is invalid,
    // so isPreviewTokenValid rejects it and the request routes normally (no preview funnel).
    const farFutureToken = '99999999999.fakedsig'
    const res = proxy(
      makeRequest('/en/about-us', { cookie: `preview_token=${farFutureToken}` })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/about-us`)
  })

  it('rewrites /about-us (no locale prefix) to /<variant>/en/preview/about-us when draft cookie is active', () => {
    // With localePrefix:'as-needed' the default locale has no URL prefix — the canonical
    // in-app navigation URL is /slug, not /en/slug.
    const res = proxy(
      makeRequest('/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/about-us`)
  })

  it('prefers URL param over an expired session cookie (editor opens fresh CMS link)', () => {
    // Fix 1 regression guard: expired cookie must not shadow a fresh, valid ?__pt= link.
    const res = proxy(
      makeRequest(`/preview/slug?__pt=${FRESH_URL_TOKEN}`, {
        cookie: `preview_token=${EXPIRED_PREVIEW_TOKEN}`,
      })
    )
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    const rewritten = new URL(raw)
    expect(rewritten.searchParams.get('__pt')).toBe(FRESH_URL_TOKEN)
    // The fresh URL token also (re)establishes the session cookie.
    expect(res.cookies.get('preview_token')?.value).toBe(FRESH_URL_TOKEN)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 3c. Active draft cookie funnels clean content URLs into the /preview subtree
// ─────────────────────────────────────────────────────────────────────────────
// App routes (cart, checkout, account, …) have no draft (CMS) representation, so they keep
// normal routing and render live data; previewable routes (content, p, c) funnel into /preview.

describe('active draft cookie: content URLs funnel into preview, app routes do not', () => {
  it.each(
    [...APP_ROUTE_SEGMENTS].flatMap((segment) => [
      ['en', segment],
      ['de', segment],
    ])
  )('keeps app route /%s/%s out of the /preview subtree', (locale, segment) => {
    const res = proxy(
      makeRequest(`/${locale}/${segment}`, {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/${locale}/${segment}`)
  })

  it('keeps nested app routes (account/orders) out of preview', () => {
    const res = proxy(
      makeRequest('/en/account/orders', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/account/orders`)
  })

  it('keeps an unprefixed app route (/cart) out of preview under an active cookie', () => {
    const res = proxy(
      makeRequest('/cart', { cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}` })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/cart`)
  })

  it('injects __pt when funnelling a clean URL into preview', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    const raw = res.headers.get('x-middleware-rewrite') ?? ''
    expect(new URL(raw).searchParams.get('__pt')).toBe(ACTIVE_PREVIEW_TOKEN)
  })

  it('funnels previewable routes (/en/p/shoe) into preview under an active cookie', () => {
    const res = proxy(
      makeRequest('/en/p/shoe', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/p/shoe`)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 3d. preview_active marker cookie (drives the client-side draft banner)
// ─────────────────────────────────────────────────────────────────────────────

describe('preview_active marker cookie', () => {
  const originalHttps = process.env.NEXT_DRAFT_MODE_HTTPS

  afterEach(() => {
    if (originalHttps === undefined) {
      delete process.env.NEXT_DRAFT_MODE_HTTPS
    } else {
      process.env.NEXT_DRAFT_MODE_HTTPS = originalHttps
    }
  })

  it('sets the marker with the draft max-age on a clean content URL with a valid token', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    const marker = res.cookies.get('preview_active')
    expect(marker?.value).toBe('1')
    expect(marker?.maxAge).toBe(60 * 60)
  })

  it('sets the marker on an app route (/en/cart) with a valid token', () => {
    const res = proxy(
      makeRequest('/en/cart', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(res.cookies.get('preview_active')?.value).toBe('1')
  })

  it.each([
    ['expired', EXPIRED_PREVIEW_TOKEN],
    ['forged', '99999999999.fakedsig'],
  ])('clears the marker when the token is %s', (_label, token) => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${token}; preview_active=1`,
      })
    )
    const marker = res.cookies.get('preview_active')
    expect(marker?.value).toBe('')
    expect(marker?.maxAge).toBe(0)
  })

  it('clears the marker with Secure; SameSite=None on an https site', () => {
    process.env.NEXT_DRAFT_MODE_HTTPS = 'true'
    const res = proxy(
      makeRequest('/en/about-us', { cookie: 'preview_active=1' })
    )
    const marker = res.cookies.get('preview_active')
    expect(marker?.maxAge).toBe(0)
    expect(marker?.secure).toBe(true)
    expect(marker?.sameSite).toBe('none')
  })

  it('sets nothing when neither cookie is present', () => {
    const res = proxy(makeRequest('/en/about-us'))
    expect(res.cookies.get('preview_active')).toBeUndefined()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 4. intlMiddleware fallthrough paths
// ─────────────────────────────────────────────────────────────────────────────

describe('intlMiddleware fallthrough', () => {
  it('passes through a redirect response from intlMiddleware (locale detection)', () => {
    const intlRes = NextResponse.redirect(`${BASE}/en/foo`)
    getIntlMiddlewareFn().mockReturnValue(intlRes)
    const res = proxy(makeRequest('/foo'))
    // Should be a redirect, not a rewrite
    expect(res.headers.get('location')).toContain('/en/foo')
  })

  it('does NOT pass through intlMiddleware redirect when draft cookie is active', () => {
    // proxy.ts guards redirect passthrough with !ctx.isPreview. This test ensures
    // the guard stays in place: preview users must never receive a locale-detection
    // redirect that would silently exit their draft session.
    const intlRes = NextResponse.redirect(`${BASE}/en/foo`)
    getIntlMiddlewareFn().mockReturnValue(intlRes)
    const res = proxy(
      makeRequest('/foo', { cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}` })
    )
    // Must be a preview rewrite (200), not the intlMiddleware redirect (3xx).
    // rewritePath() is non-null iff x-middleware-rewrite is present — verifies
    // handlePreviewPath ran instead of the redirect passthrough.
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/foo`)
    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })

  it('drops an intlMiddleware redirect on an explicit /preview/foo URL', () => {
    getIntlMiddlewareFn().mockReturnValue(
      NextResponse.redirect(`${BASE}/en/preview/foo`)
    )
    const res = proxy(makeRequest(`/preview/foo?__pt=${FRESH_URL_TOKEN}`))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/preview/foo`)
    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })

  it('rewrites /en/product to /<variant>/en/product when intl returns no rewrite', () => {
    const res = proxy(makeRequest('/en/product'))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/product`)
  })

  it('rewrites /foo/bar (no locale) to /<variant>/en/foo/bar', () => {
    const res = proxy(makeRequest('/foo/bar'))
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/foo/bar`)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 5. Correlation ID propagation
// ─────────────────────────────────────────────────────────────────────────────

describe('correlation ID', () => {
  it('generates a new correlation ID when the existing one is absent or invalid', () => {
    getIsValidCorrelationId().mockReturnValue(false)
    proxy(makeRequest('/en/page', { correlationId: 'invalid' }))
    expect(getGenerateCorrelationId()).toHaveBeenCalled()
  })

  it('reuses the existing correlation ID when it is valid', () => {
    getIsValidCorrelationId().mockReturnValue(true)
    proxy(makeRequest('/en/page', { correlationId: 'existing-id' }))
    expect(getGenerateCorrelationId()).not.toHaveBeenCalled()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 6. Cookie-based variant — internal rewrite, clean public URL
// ─────────────────────────────────────────────────────────────────────────────
// The integrations cookie (written by /setup) drives variant selection.
// The proxy rewrites internally to the variant route but keeps the browser URL
// clean — no redirect, just an internal Next.js rewrite that partitions the ISR cache.

describe('cookie-based variant (internal rewrite, clean URL)', () => {
  it('rewrites to alt-variant internally when the non-default cookie is present', () => {
    const res = proxy(
      makeRequest('/en/product', {
        cookie: 'integrations=acme_finder_pages_none_acme',
      })
    )
    expect(res.status).not.toBe(302)
    expect(rewritePath(res)).toBe(`/${ALT_VARIANT}/en/product`)
  })

  it('rewrites to the mock_none_mock_mock_mock variant when the mock integrations cookie is present', () => {
    const res = proxy(
      makeRequest('/en/product', {
        cookie: 'integrations=mock_none_mock_mock_mock',
      })
    )
    expect(res.status).not.toBe(302)
    expect(rewritePath(res)).toBe('/~mock_none_mock_mock_mock/en/product')
  })

  it('rewrites to default-variant when the default integrations cookie is present', () => {
    const res = proxy(
      makeRequest('/en/product', {
        cookie: 'integrations=acme_none_pages_none_acme',
      })
    )
    expect(res.status).not.toBe(302)
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/product`)
  })

  it('rewrites to default-variant when no integrations cookie is present', () => {
    const res = proxy(makeRequest('/en/product'))
    expect(res.status).not.toBe(302)
    expect(rewritePath(res)).toBe(`/${DEFAULT_VARIANT}/en/product`)
  })

  it('rewrites a default-locale unprefixed path to the alt-variant internal route', () => {
    const res = proxy(
      makeRequest('/setup', {
        cookie: 'integrations=acme_finder_pages_none_acme',
      })
    )
    expect(res.status).not.toBe(302)
    expect(rewritePath(res)).toBe(`/${ALT_VARIANT}/en/setup`)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 7. x-next-intl-locale forwarding
// ─────────────────────────────────────────────────────────────────────────────
// The next-intl plugin reads x-next-intl-locale from request headers to populate
// requestLocale in getRequestConfig. Without it, translations fall back to the
// default (English) locale even when browsing /de/... pages.

describe('x-next-intl-locale forwarding', () => {
  it('sets x-next-intl-locale to the explicit locale for /de/... paths', () => {
    const res = proxy(makeRequest('/de/page'))
    expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
      'de'
    )
  })

  it('sets x-next-intl-locale to the default locale for unprefixed paths', () => {
    const res = proxy(makeRequest('/page'))
    expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
      'en'
    )
  })

  it('sets x-next-intl-locale to the default locale for /en/... paths', () => {
    const res = proxy(makeRequest('/en/page'))
    expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
      'en'
    )
  })

  it('reads locale from intlMiddleware x-middleware-rewrite when present', () => {
    // Production intlMiddleware returns a rewrite (with x-middleware-rewrite) for
    // locale-prefixed paths. Its rewrite URL has the locale in position [1] but
    // no variant prefix (the variant prefix is added by our proxy, not intlMiddleware).
    // The default mock returns NextResponse.next() with no rewrite, so the
    // locale-from-rewrite branch in buildRequestContext is exercised only here.
    const intlRes = NextResponse.next()
    intlRes.headers.set('x-middleware-rewrite', `${BASE}/de/page`)
    getIntlMiddlewareFn().mockReturnValue(intlRes)
    const res = proxy(makeRequest('/page'))
    // /page request URL would resolve to default locale 'en'; the rewrite says 'de'
    expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
      'de'
    )
  })

  describe('x-next-intl-locale forwarding — preview paths', () => {
    it('sets x-next-intl-locale to the default locale for /preview/... paths', () => {
      const res = proxy(makeRequest('/preview/slug'))
      expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
        'en'
      )
    })

    it('sets x-next-intl-locale to de for /de/preview/... paths', () => {
      const res = proxy(makeRequest('/de/preview/slug'))
      expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
        'de'
      )
    })

    it('sets x-next-intl-locale for cookie-driven preview on /de/... paths', () => {
      const res = proxy(
        makeRequest('/de/about-us', {
          cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
        })
      )
      expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(
        'de'
      )
    })
  })
})

describe('request path forwarding', () => {
  const header = 'x-middleware-request-x-shopin-request-path'

  it('forwards the path and query without the locale prefix', () => {
    const res = proxy(makeRequest('/de/account/orders?page=3'))
    expect(res.headers.get(header)).toBe('/account/orders?page=3')
  })

  it('forwards an unprefixed path as is', () => {
    const res = proxy(makeRequest('/account'))
    expect(res.headers.get(header)).toBe('/account')
  })

  it('overwrites a client-sent value', () => {
    const res = proxy(
      new NextRequest(`${BASE}/account`, {
        headers: { 'x-shopin-request-path': '//evil.com' },
      })
    )
    expect(res.headers.get(header)).toBe('/account')
  })

  it('drops a client-sent value on preview paths', () => {
    const res = proxy(
      new NextRequest(`${BASE}/preview/slug`, {
        headers: { 'x-shopin-request-path': '//evil.com' },
      })
    )
    expect(res.headers.get(header)).toBeNull()
  })
})

describe('proxy matcher', () => {
  // The demo's variant segment is an encoded selection: the proxy must see it, or neither the leaked-~ guard nor
  // the variant rewrite runs (the matcher skips paths with a dot, as static files)
  it('reaches every path with a demo selection as its variant segment', () => {
    const selection = encodeSelection({
      commerce: 'acme',
      cms: 'pages',
      psp: 'mock',
      auth: 'acme',
    })
    const matchers = proxyConfig.matcher.map((m) => new RegExp(`^${m}$`))

    for (const path of [`/~${selection}`, `/~${selection}/en/about-us`]) {
      expect(matchers.some((matcher) => matcher.test(path))).toBe(true)
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Framing: only preview responses may be framed, by the CMS's preview origins
// ─────────────────────────────────────────────────────────────────────────────

describe('preview framing', () => {
  const PREVIEW_CSP =
    "frame-ancestors 'self' https://cms.example http://localhost:3002"

  it("lets exactly the CMS's preview origins frame a preview page", () => {
    const res = proxy(makeRequest(`/preview/slug?__pt=${ACTIVE_PREVIEW_TOKEN}`))
    expect(res.headers.get('content-security-policy')).toBe(PREVIEW_CSP)
  })

  it('sets it on cookie-driven preview navigation too', () => {
    const res = proxy(
      makeRequest('/en/about-us', {
        cookie: `preview_token=${ACTIVE_PREVIEW_TOKEN}`,
      })
    )
    expect(res.headers.get('content-security-policy')).toBe(PREVIEW_CSP)
  })

  it('sets no framing header on a normal page', () => {
    const res = proxy(makeRequest('/en/about-us'))
    expect(res.headers.get('content-security-policy')).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Synthetic traffic: the marker keeps the browser out of the data layer
// ─────────────────────────────────────────────────────────────────────────────

describe('synthetic-traffic marker', () => {
  function syntheticRequest(path: string, value = '1') {
    return new NextRequest(`${BASE}${path}`, {
      headers: { 'x-synthetic-traffic': value },
    })
  }

  it('sets the session cookie on a marked page request', () => {
    const res = proxy(syntheticRequest('/en/cart'))

    const cookie = res.cookies.get('synthetic_traffic')
    expect(cookie?.value).toBe('1')
    expect(cookie?.maxAge).toBeUndefined()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it('marks a request the proxy redirects too', () => {
    const res = proxy(syntheticRequest(`/${DEFAULT_VARIANT}/en`))

    expect(res.status).toBe(308)
    expect(res.cookies.get('synthetic_traffic')?.value).toBe('1')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it.each([
    ['without the header', makeRequest('/en/cart')],
    ['with another value', syntheticRequest('/en/cart', 'true')],
  ])('leaves a request %s unmarked', (_name, request) => {
    const res = proxy(request)

    expect(res.cookies.get('synthetic_traffic')).toBeUndefined()
    expect(res.headers.get('cache-control')).toBeNull()
  })

  function unmarkedWithCookie(headers: Record<string, string>) {
    return new NextRequest(`${BASE}/en/cart`, {
      headers: { cookie: 'synthetic_traffic=1', ...headers },
    })
  }

  it('clears the cookie on a later unmarked page load', () => {
    const res = proxy(unmarkedWithCookie({ 'sec-fetch-dest': 'document' }))

    expect(res.cookies.get('synthetic_traffic')?.value).toBe('')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  // Next strips `rsc` and `next-router-prefetch` before the proxy; what reaches it is the Fetch Metadata
  it.each([
    ['a client navigation', { 'sec-fetch-dest': 'empty', 'rsc': '1' }],
    [
      'a <Link> prefetch',
      { 'sec-fetch-dest': 'empty', 'next-router-prefetch': '1' },
    ],
  ])('keeps the cookie on %s', (_name, headers) => {
    const res = proxy(unmarkedWithCookie(headers))

    expect(res.cookies.get('synthetic_traffic')).toBeUndefined()
    expect(res.headers.get('cache-control')).toBeNull()
  })
})

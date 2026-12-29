import createMiddleware from 'next-intl/middleware'
import { NextRequest, NextResponse } from 'next/server'
import {
  I18N_CONFIG,
  listLocales,
  getLocale,
  CORRELATION_ID_HEADER,
  PREVIEW_ACTIVE_COOKIE,
  PREVIEW_TOKEN_COOKIE,
  PREVIEW_TOKEN_INTERNAL_PARAM,
  SYNTHETIC_TRAFFIC_COOKIE,
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from '@config/constants'
import { routing } from '@/i18n/routing'
import {
  generateCorrelationId,
  isValidCorrelationId,
} from '@core/logger-config'
import {
  hasVariantPrefix,
  DEFAULT_VARIANT_SEGMENT,
  resolveVariant,
  encodeVariant,
  withSiteIndex,
} from '@/lib/variant/variant-key'
import { getSiteUrls, resolveSiteIndex } from '@/lib/site-url'
import {
  isSiteHttps,
  DRAFT_COOKIE_MAX_AGE_SEC,
  isPreviewTokenValid,
} from '@/lib/draft-mode'
import { isAppRouteSegment } from '@/lib/app-route-segments'
import { REQUEST_PATH_HEADER } from '@/lib/request-context/request-path'
import { cmsPreview } from '@/lib/integrations.generated'
import { createMaintenance } from '@/lib/maintenance'

const intlMiddleware = createMiddleware(routing)
// Read once, when the proxy loads; instrumentation.ts reads it at start, so a bad value stops `next start`
const maintenance = createMaintenance(process.env, isSiteHttps())
/**
 * Pages that finish a payment started before maintenance: the shopper's return, the order confirmation it leads to
 * (the BFF serves an order only to its owner's session) and the psp's own page, if it has one.
 */
const PAYMENT_FINISH =
  /^(checkout\/payment\/return|checkout\/complete|demo\/payment\/[^/]+)$/

const knownLocalePrefixes = new Set(listLocales().map((l) => l.urlPrefix))
const defaultLocalePrefix = getLocale(I18N_CONFIG.defaultLocale).urlPrefix

// ─── Small helpers ────────────────────────────────────────────────────────────

function resolveCorrelationId(request: NextRequest): string {
  const existing = request.headers.get(CORRELATION_ID_HEADER)
  return existing && isValidCorrelationId(existing)
    ? existing
    : generateCorrelationId()
}

// ─── Request context ──────────────────────────────────────────────────────────

interface RequestContext {
  segments: string[]
  firstSegment: string
  firstIsLocale: boolean
  locale: string
  draftCookieToken: string | undefined
  isDraftActive: boolean
  isPathPreview: boolean
  isPreview: boolean
  variantKey: string
  correlationId: string
}

/**
 * Build per-request context from the incoming request and intlMiddleware's response.
 *
 * Per next-intl docs, the resolved locale is read from the x-middleware-rewrite
 * header rather than being computed independently, so our locale resolution stays
 * in sync with next-intl's own logic across version upgrades.
 */
function buildRequestContext(
  request: NextRequest,
  intlResponse: NextResponse
): RequestContext {
  const segments = request.nextUrl.pathname.split('/').filter(Boolean)
  const firstSegment = segments[0] ?? ''

  // Read locale from intlMiddleware's rewrite URL; fall back to request URL when
  // intlMiddleware issued a redirect (no x-middleware-rewrite) or plain next().
  const rewrittenUrl = intlResponse.headers.get('x-middleware-rewrite')
  const [, intlLocale] = new URL(rewrittenUrl || request.url).pathname.split(
    '/'
  )
  const locale = knownLocalePrefixes.has(intlLocale)
    ? intlLocale
    : defaultLocalePrefix

  const firstIsLocale = !!firstSegment && knownLocalePrefixes.has(firstSegment)
  const draftCookieToken = request.cookies.get(PREVIEW_TOKEN_COOKIE)?.value
  // proxy.ts runs in the Node.js runtime (Next 16 Proxy), so we verify the full
  // HMAC signature here — not just the exp claim. A forged or expired cookie is
  // treated as absent and never establishes a preview session.
  const isDraftActive = isPreviewTokenValid(draftCookieToken)
  const isPathPreview =
    firstSegment === 'preview' || (firstIsLocale && segments[1] === 'preview')
  // Under an active draft cookie, clean content URLs are funneled into the /preview subtree;
  // app routes (cart, account, …) keep normal routing and show the banner client-side.
  const routeSegment = firstIsLocale ? segments[1] : firstSegment
  const isAppRoute = isAppRouteSegment(routeSegment)
  const isPreview = isPathPreview || (isDraftActive && !isAppRoute)

  // Preview always uses the default variant — no A/B testing in editorial preview sessions.
  // The site index rides on the same segment; an unlisted host adds nothing, so its path is today's.
  const variantKey = withSiteIndex(
    isPreview
      ? DEFAULT_VARIANT_SEGMENT
      : encodeVariant(resolveVariant((n) => request.cookies.get(n)?.value)),
    resolveSiteIndex(
      request.headers.get('host'),
      request.headers.get('x-forwarded-host')
    )
  )

  return {
    segments,
    firstSegment,
    firstIsLocale,
    locale,
    draftCookieToken,
    isDraftActive,
    isPathPreview,
    isPreview,
    variantKey,
    correlationId: resolveCorrelationId(request),
  }
}

/** Keeps the non-HttpOnly preview_active marker in sync with the draft session. */
function syncDraftMarkerCookie(
  request: NextRequest,
  response: NextResponse,
  isActive: boolean
): void {
  if (!isActive && !request.cookies.has(PREVIEW_ACTIVE_COOKIE)) {
    return
  }
  // Same attributes on set and clear, or the clear is rejected in the CMS iframe
  const isSiteSsl = isSiteHttps()
  response.cookies.set({
    name: PREVIEW_ACTIVE_COOKIE,
    value: isActive ? '1' : '',
    path: '/',
    maxAge: isActive ? DRAFT_COOKIE_MAX_AGE_SEC : 0,
    secure: isSiteSsl,
    sameSite: isSiteSsl ? 'none' : 'lax',
  })
}

// ─── Rewrite helper ───────────────────────────────────────────────────────────

/**
 * Create a rewrite response following the next-intl middleware composition pattern.
 *   - `headers: intlResponse.headers` preserves NEXT_LOCALE cookies and any other
 *     response headers intlMiddleware may add in future versions.
 *   - `request.headers` carries x-next-intl-locale (required by getLocale() in server
 *     components) and the correlation ID.
 *
 * Why x-next-intl-locale must be set explicitly:
 * intlMiddleware sets X-NEXT-INTL-LOCALE via `request: { headers }` on its own
 * NextResponse.rewrite() call. Our rewrite (which adds the variant prefix) replaces
 * that rewrite entirely — server components only see the headers from *our* response.
 * { headers: intlResponse.headers } only carries response headers to the browser,
 * not request headers to server components, so we must forward the locale ourselves.
 *
 * @see https://next-intl.dev/docs/routing/middleware#composing-other-middlewares
 */
function rewrite(
  request: NextRequest,
  pathname: string,
  ctx: RequestContext,
  intlResponse: NextResponse
): NextResponse {
  const url = request.nextUrl.clone()
  url.pathname = pathname

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(CORRELATION_ID_HEADER, ctx.correlationId)
  requestHeaders.set('x-next-intl-locale', ctx.locale)
  // Always overwritten, so a client-sent value never reaches the layouts
  const publicSegments = ctx.firstIsLocale
    ? ctx.segments.slice(1)
    : ctx.segments
  requestHeaders.set(
    REQUEST_PATH_HEADER,
    `/${publicSegments.join('/')}${request.nextUrl.search}`
  )

  return NextResponse.rewrite(url, {
    headers: intlResponse.headers,
    request: { headers: requestHeaders },
  })
}

// ─── Route handlers ───────────────────────────────────────────────────────────

/** Preview pages may be framed by the shop itself and the configured CMS's preview origins (its editor), nothing else. */
const PREVIEW_FRAME_ANCESTORS = [
  "'self'",
  // Plain http(s) origins only, less the `/` the address bar adds. The URL parser keeps `*`, `;` and `,` in a host,
  // so the pattern refuses wildcards and CSP separators; `canParse` still refuses what it matches but cannot parse
  // (a port above 65535). Each refused value is logged once, at load.
  ...(cmsPreview?.origins ?? []).flatMap((value) => {
    const o = value.replace(/\/$/, '')
    if (
      /^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(o) &&
      URL.canParse(o) &&
      new URL(o).origin === o
    ) {
      return [o]
    }
    console.warn(
      `CMS preview origin refused, not a plain http(s) origin: ${value}`
    )
    return []
  }),
].join(' ')

/** Preview paths — either explicit /preview/… URL or cookie-driven in-app navigation. */
function handlePreviewPath(
  request: NextRequest,
  ctx: RequestContext,
  intlResponse: NextResponse
): NextResponse {
  const {
    segments,
    firstSegment,
    firstIsLocale,
    locale,
    draftCookieToken,
    isPathPreview,
    variantKey,
  } = ctx

  let internalPathname: string
  if (isPathPreview) {
    internalPathname = firstIsLocale
      ? `/${variantKey}/${segments.join('/')}`
      : `/${variantKey}/${locale}/${segments.join('/')}`
  } else {
    // Cookie-driven navigation on a clean /locale/... path: inject /preview/ after the locale.
    internalPathname = firstIsLocale
      ? `/${variantKey}/${firstSegment}/preview/${segments.slice(1).join('/')}`
      : `/${variantKey}/${locale}/preview/${segments.join('/')}`
  }

  const rewriteUrl = request.nextUrl.clone()
  rewriteUrl.pathname = internalPathname

  // Prefer the session cookie when it is still valid; fall back to the __pt URL
  // param so that a fresh CMS preview link works even when the browser holds a
  // stale (expired) cookie. Without this check an expired cookie silently wins
  // over a fresh URL token and every preview link 404s until cookies are cleared.
  //
  // Both sources are fully verified (HMAC signature + exp) before they can establish
  // a session — proxy.ts runs in the Node.js runtime, so node:crypto is available here.
  // A forged token (valid-looking exp, bad signature) is rejected and never mints the
  // session cookie below, so a tampered preview link cannot establish preview state.
  const urlParamRaw =
    request.nextUrl.searchParams.get(PREVIEW_TOKEN_INTERNAL_PARAM) ?? undefined
  const urlParamToken = isPreviewTokenValid(urlParamRaw)
    ? urlParamRaw
    : undefined
  const activeCookieToken = isPreviewTokenValid(draftCookieToken)
    ? draftCookieToken
    : undefined
  const activeToken = activeCookieToken ?? urlParamToken

  if (
    activeToken &&
    !rewriteUrl.searchParams.has(PREVIEW_TOKEN_INTERNAL_PARAM)
  ) {
    rewriteUrl.searchParams.set(PREVIEW_TOKEN_INTERNAL_PARAM, activeToken)
  }

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(CORRELATION_ID_HEADER, ctx.correlationId)
  requestHeaders.set('x-next-intl-locale', ctx.locale)
  requestHeaders.delete(REQUEST_PATH_HEADER)

  // Preview ignores intl's locale redirect; drop its Location or the browser follows it
  const responseHeaders = new Headers(intlResponse.headers)
  responseHeaders.delete('location')
  responseHeaders.set(
    'Content-Security-Policy',
    `frame-ancestors ${PREVIEW_FRAME_ANCESTORS}`
  )

  const response = NextResponse.rewrite(rewriteUrl, {
    headers: responseHeaders,
    request: { headers: requestHeaders },
  })

  // Establish / refresh the draft session cookie so subsequent in-app navigations
  // continue to be routed through the preview subtree.
  if (activeToken) {
    const isSiteSsl = isSiteHttps()
    response.cookies.set({
      name: PREVIEW_TOKEN_COOKIE,
      value: activeToken,
      httpOnly: true,
      path: '/',
      maxAge: DRAFT_COOKIE_MAX_AGE_SEC,
      secure: isSiteSsl,
      sameSite: isSiteSsl ? 'none' : 'lax',
    })
  }
  syncDraftMarkerCookie(request, response, !!activeToken)

  return response
}

/** Standard routing: inject variant prefix, delegate locale to intlMiddleware's output. */
function handleStandardPath(
  request: NextRequest,
  ctx: RequestContext,
  intlResponse: NextResponse
): NextResponse {
  const { segments, firstIsLocale, locale, variantKey } = ctx

  let internalPathname: string
  if (firstIsLocale) {
    // Explicit locale: /de/foo → /${variantKey}/de/foo
    internalPathname = `/${variantKey}/${segments.join('/')}`
  } else if (segments.length > 0) {
    // Unprefixed path: /foo → /${variantKey}/${locale}/foo
    internalPathname = `/${variantKey}/${locale}/${segments.join('/')}`
  } else {
    // Root: / → /${variantKey}/${locale}
    internalPathname = `/${variantKey}/${locale}`
  }

  const response = rewrite(request, internalPathname, ctx, intlResponse)
  syncDraftMarkerCookie(request, response, ctx.isDraftActive)
  return response
}

// ─── Middleware entry point ───────────────────────────────────────────────────

/** A first segment as the router reads it, so `%7E` counts as `~`; undecodable counts as internal too. */
function decodedFirstSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return '~'
  }
}

function route(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl

  // [variant]-segment guard: the ~ prefix is an internal implementation detail and
  // must never appear in public URLs. Any ~-prefixed first segment is 308-redirected
  // to the clean path. Next.js middleware never re-runs on its own rewrite targets,
  // so our internal ~-prefixed rewrites do NOT trigger this guard.
  const firstSegment = pathname.split('/').filter(Boolean)[0] ?? ''
  if (hasVariantPrefix(decodedFirstSegment(firstSegment))) {
    const stripped = pathname.slice(1 + firstSegment.length) || '/'
    const url = request.nextUrl.clone()
    url.pathname = stripped
    return NextResponse.redirect(url, 308)
  }

  // Run intlMiddleware first per next-intl docs recommendation for middleware
  // composition. Its response carries x-next-intl-locale, NEXT_LOCALE cookies,
  // and the resolved locale via x-middleware-rewrite — all preserved in our rewrites.
  const intlResponse = intlMiddleware(request)
  const ctx = buildRequestContext(request, intlResponse)

  // A verified preview session passes (the CMS's cross-site iframe does not send the Lax bypass cookie), and so does
  // a payment started before the switch: its return still settles it
  // A browser intl sends to its language (a German one on `/`) gets the page in that language
  const intlTarget = intlResponse.headers.get('location')
  const blocked = maintenance?.(
    request,
    // A target without a locale prefix ('' for `/`) gets the default locale's page: urlPrefixToRfc falls back to it
    intlTarget
      ? new URL(intlTarget, request.url).pathname.split('/')[1]!
      : ctx.locale,
    PAYMENT_FINISH.test(
      (ctx.firstIsLocale ? ctx.segments.slice(1) : ctx.segments).join('/')
    ) ||
      ctx.isDraftActive ||
      isPreviewTokenValid(
        request.nextUrl.searchParams.get(PREVIEW_TOKEN_INTERNAL_PARAM)
      )
  )
  if (blocked) {
    return blocked
  }

  // For non-preview paths, pass intlMiddleware's locale-detection redirects through.
  // Preview skips this — locale-detection redirects would break the preview flow.
  if (!ctx.isPreview && intlResponse.headers.get('location')) {
    return intlResponse
  }

  if (ctx.isPreview) {
    return handlePreviewPath(request, ctx, intlResponse)
  }
  return handleStandardPath(request, ctx, intlResponse)
}

/**
 * A Server Action call that does not come from a page of a configured site: refused, also without an `Origin` header.
 * On top of Next's own check, which compares `Origin` with the request's host only. A path the matcher skips has only
 * that one, and so has a shop with neither SITE_URLS nor FRONTEND_URL.
 */
function isForeignAction(request: NextRequest): boolean {
  const isAction =
    request.method === 'POST' &&
    (request.headers.has('next-action') ||
      // A form that posts to an action before its JavaScript has loaded
      /^multipart\/form-data/i.test(request.headers.get('content-type') ?? ''))
  const sites = isAction ? getSiteUrls() : []
  const origin = request.headers.get('origin')
  if (!sites.length || sites.some((url) => new URL(url).origin === origin)) {
    return false
  }
  console.warn(
    `Server Action refused: origin ${JSON.stringify(origin?.slice(0, 200))} is not in SITE_URLS (or FRONTEND_URL without it)`
  )
  return true
}

export default function proxy(request: NextRequest) {
  if (isForeignAction(request)) {
    return new NextResponse(null, { status: 403 })
  }
  const response = route(request)
  // Synthetic traffic keeps the browser out of the data layer (spans are marked by tracing); grants nothing
  if (
    request.headers.get(SYNTHETIC_TRAFFIC_HEADER) === SYNTHETIC_TRAFFIC_VALUE
  ) {
    response.cookies.set({
      name: SYNTHETIC_TRAFFIC_COOKIE,
      value: SYNTHETIC_TRAFFIC_VALUE,
      path: '/',
      secure: isSiteHttps(),
      sameSite: 'lax',
    })
  } else if (
    request.cookies.has(SYNTHETIC_TRAFFIC_COOKIE) &&
    // Only a page load: Next strips the RSC and prefetch headers before the proxy, so a client navigation or a
    // <Link> prefetch of the marked session is told apart by Fetch Metadata (they send `empty`)
    request.headers.get('sec-fetch-dest') === 'document'
  ) {
    // Marked once, not now: the browser's tags run again
    response.cookies.delete(SYNTHETIC_TRAFFIC_COOKIE)
  } else {
    return response
  }
  // A shared cache must never hand this Set-Cookie to another visitor
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  // Match internationalized pathnames and variant-key URLs (redirected to clean path).
  // Excludes static assets and API routes.
  matcher: [
    '/',
    '/((?!api|_next/static|_next/image|favicon.ico|images|.*\\.).*)',
  ],
}

/**
 * Maintenance mode: while MAINTENANCE_MODE is true, every storefront page answers 503 with a localized page.
 *
 * Read once, when the proxy loads. Operators and editors pass with `?maintenance_bypass=<MAINTENANCE_BYPASS_SECRET>`:
 * the proxy redirects to the same URL without the secret and sets an HttpOnly cookie holding an HMAC of it, so the
 * secret shows in a URL only on that first request. Changing the secret ends every bypass cookie.
 */
import { createHash, createHmac } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { urlPrefixToRfc, type SupportedLocale } from '@config/constants'
import {
  createDraftToken,
  timingSafeEqualSecrets,
  verifyDraftToken,
} from '@core/draft-token'
import { relativeRedirect } from '@/lib/relative-redirect'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'

const BYPASS_PARAM = 'maintenance_bypass'
const BYPASS_COOKIE = 'maintenance-bypass'
const BYPASS_MAX_AGE_SEC = 12 * 60 * 60

const TEXT: Record<SupportedLocale, { title: string; message: string }> = {
  'en-US': enUS.maintenance,
  'de-DE': deDE.maintenance,
}

/** Self-contained: no script and no `_next` asset, which a deploy in progress may not serve. */
const page = (
  lang: string,
  { title, message }: { title: string; message: string }
) =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:36rem;padding:1.5rem;text-align:center}</style></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`

/** Translations are text: `&` or `<` in them must not become markup. */
const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex')

function readSwitch(value = ''): boolean {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'true' || normalized === 'false' || normalized === '') {
    return normalized === 'true'
  }
  throw new Error(
    `MAINTENANCE_MODE must be true, false or empty, not "${value}"`
  )
}

/**
 * The maintenance gate, or null when the shop is open. Throws, naming the variable, on a value it cannot read.
 * The gate returns the response to send (the 503 page, or the redirect that sets the bypass cookie), or null to
 * serve the page as usual: for a bypass cookie, or a request the caller lets through (`passes`).
 */
export function createMaintenance(
  env: Record<string, string | undefined>,
  secure: boolean
) {
  if (!readSwitch(env.MAINTENANCE_MODE)) {
    return null
  }
  const retryAfter = env.MAINTENANCE_RETRY_AFTER?.trim() || '3600'
  if (!/^[1-9]\d*$/.test(retryAfter)) {
    throw new Error(
      'MAINTENANCE_RETRY_AFTER must be a positive number of seconds'
    )
  }
  const secret = env.MAINTENANCE_BYPASS_SECRET ?? ''
  if (secret && secret.length < 32) {
    throw new Error('MAINTENANCE_BYPASS_SECRET must be at least 32 characters')
  }
  const secretHash = sha256(secret)
  // Its own key, so no other token signed with the same secret passes as a bypass cookie
  const cookieKey = createHmac('sha256', secret)
    .update('shopin:maintenance-bypass:v1')
    .digest('base64url')
  const pages = Object.fromEntries(
    Object.entries(TEXT).map(([lang, { title, message }]) => [
      lang,
      page(lang, { title: escapeHtml(title), message: escapeHtml(message) }),
    ])
  ) as Record<SupportedLocale, string>

  return (request: NextRequest, urlPrefix: string, passes: boolean) => {
    if (secret) {
      // Before the preview pass: the secret leaves the address bar in every browser
      const given = request.nextUrl.searchParams.get(BYPASS_PARAM)
      if (given !== null && timingSafeEqualSecrets(sha256(given), secretHash)) {
        const url = request.nextUrl.clone()
        url.searchParams.delete(BYPASS_PARAM)
        // Path-only: behind a proxy the server may not know its public host
        const response = relativeRedirect(url.pathname + url.search)
        response.headers.set('Cache-Control', 'private, no-store')
        // The expiry is signed into the value: a copied cookie ends with it too
        response.cookies.set({
          name: BYPASS_COOKIE,
          value: createDraftToken(cookieKey, BYPASS_MAX_AGE_SEC),
          httpOnly: true,
          path: '/',
          sameSite: 'lax',
          secure,
          maxAge: BYPASS_MAX_AGE_SEC,
        })
        return response
      }
      const cookie = request.cookies.get(BYPASS_COOKIE)?.value
      if (cookie && verifyDraftToken(cookie, cookieKey, BYPASS_MAX_AGE_SEC)) {
        return null
      }
    }
    if (passes) {
      return null
    }
    return new NextResponse(pages[urlPrefixToRfc(urlPrefix)], {
      status: 503,
      headers: {
        'Retry-After': retryAfter,
        'Cache-Control': 'no-store',
        'Content-Type': 'text/html; charset=utf-8',
      },
    })
  }
}

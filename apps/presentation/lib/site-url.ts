import 'server-only'
import { I18N_CONFIG, getLocale, listLocales } from '@config/constants'

/**
 * URL prefix of the default locale ("en"). next-intl runs with
 * localePrefix: 'as-needed', so the default locale is served WITHOUT a prefix —
 * /en/foo 307-redirects to /foo. Canonicals and hreflang must therefore omit it,
 * otherwise every one of them points at a redirect.
 */
const DEFAULT_LOCALE_URL_PREFIX = getLocale(I18N_CONFIG.defaultLocale).urlPrefix

function trimSlashes(s: string): string {
  return s.replace(/^\/+|\/+$/g, '')
}

/** Hosts that may be listed with http: (the local and E2E stacks). */
const PLAIN_HTTP_HOSTS = new Set(['localhost', '127.0.0.1'])

/** One site URL as origin plus base path, no trailing slash; throws naming its variable (`name`) and the value. */
function parseSiteUrl(entry: string, name: string): string {
  // Shown without user info, query or hash: a secret in a mistyped entry stays out of the logs
  const shown = entry.replace(/^.*@/, '***@').replace(/[?#].*$/, '')
  const fail = (why: string): never => {
    throw new Error(`${name} "${shown}" ${why}`)
  }
  if (!URL.canParse(entry)) {
    fail('is not an absolute URL')
  }
  const url = new URL(entry)
  if (url.username || url.password) {
    fail('must not carry user info')
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && PLAIN_HTTP_HOSTS.has(url.hostname))
  ) {
    fail('must use https: (http: only for localhost and 127.0.0.1)')
  }
  if (/[?#]/.test(entry)) {
    fail('must not carry a query or hash')
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

function parseSiteUrls(): string[] {
  const list = process.env.SITE_URLS?.trim()
  if (!list) {
    // Unset: one site, FRONTEND_URL (it also feeds BFF CORS and the mock PSP), checked like a SITE_URLS entry
    const frontendUrl = process.env.FRONTEND_URL?.trim()
    return frontendUrl ? [parseSiteUrl(frontendUrl, 'FRONTEND_URL')] : []
  }
  const urls = list
    .split(',')
    .map((entry) => parseSiteUrl(entry.trim(), 'SITE_URLS entry'))
  const hosts = urls.map((url) => new URL(url).host)
  const duplicate = hosts.find((host, i) => hosts.indexOf(host) !== i)
  if (duplicate) {
    throw new Error(`SITE_URLS lists host ${duplicate} twice`)
  }
  return urls
}

let parsed: { raw: string; urls: string[]; hosts: string[] } | undefined

/** Parsed on first use and again only when either variable changes. */
function sites(): { urls: string[]; hosts: string[] } {
  const raw = `${process.env.SITE_URLS}|${process.env.FRONTEND_URL}`
  if (parsed?.raw !== raw) {
    const urls = parseSiteUrls()
    const hosts = urls.map((url) => new URL(url).host)
    parsed = { raw, urls, hosts }
  }
  return parsed
}

/**
 * The sites this storefront serves: SITE_URLS (comma-separated, first is the default), else FRONTEND_URL, else
 * none. An invalid SITE_URLS entry or FRONTEND_URL throws.
 */
export function getSiteUrls(): string[] {
  return sites().urls
}

/**
 * Index into getSiteUrls() for a request: `Host` when it equals a listed host, else the first `x-forwarded-host`
 * value when that equals one, else 0. Exact match only (lower-case, port included): a header is a selector, never
 * text that reaches a page.
 */
export function resolveSiteIndex(
  host: string | null,
  forwardedHost: string | null
): number {
  const { hosts } = sites()
  const indexOf = (value: string | null | undefined) =>
    hosts.indexOf(value?.trim().toLowerCase() ?? '')
  const byHost = indexOf(host)
  return byHost >= 0
    ? byHost
    : Math.max(indexOf(forwardedHost?.split(',')[0]), 0)
}

/**
 * Absolute, canonical URL for a page.
 *
 * The default locale prefix is dropped (see DEFAULT_LOCALE_URL_PREFIX) and path
 * segments are joined slash-safely, so callers can pass route prefixes and slugs
 * separately, e.g. buildCanonicalUrl(base, 'de', 'p', 'rote-schuhe').
 * With no path segments the site root ("https://example.com/") is returned.
 */
export function buildCanonicalUrl(
  baseUrl: string,
  localePrefix: string,
  ...pathSegments: string[]
): string {
  const prefix =
    localePrefix === DEFAULT_LOCALE_URL_PREFIX ? '' : (localePrefix ?? '')
  const segments = [prefix, ...pathSegments].map(trimSlashes).filter(Boolean)
  const base = baseUrl.replace(/\/$/, '')
  return segments.length > 0 ? `${base}/${segments.join('/')}` : `${base}/`
}

/**
 * hreflang map (RFC 5646 tag → absolute URL) for one page across all locales.
 *
 * @param slug - Slug used for locales missing from slugByLocale. Pass '' for the site root.
 * @param slugByLocale - Localized slugs keyed by RFC 5646 tag (e.g. { 'de-DE': 'rote-schuhe' }).
 * @param pathPrefix - Route prefix in front of the slug (e.g. 'p' for PDP, 'c' for PLP).
 */
export function buildHreflangLanguages(
  baseUrl: string,
  slug: string,
  slugByLocale?: Record<string, string>,
  pathPrefix = ''
): Record<string, string> {
  const base = baseUrl.replace(/\/$/, '')
  const slugFor = (rfc: string) => slugByLocale?.[rfc] ?? slug
  const languages: Record<string, string> = {}
  for (const { language, urlPrefix } of listLocales()) {
    languages[language] = buildCanonicalUrl(
      base,
      urlPrefix,
      pathPrefix,
      slugFor(language)
    )
  }
  languages['x-default'] = languages[I18N_CONFIG.defaultLocale]
  return languages
}

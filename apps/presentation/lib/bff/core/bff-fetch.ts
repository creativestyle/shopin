/**
 * Core BFF fetch utility
 *
 * This module provides the core fetch wrapper that handles:
 * - Data source headers
 * - Language headers
 * - Cookie handling
 * - Request formatting
 *
 * The baseUrl parameter is provided by the calling code (server or client)
 */

import { I18N_CONFIG, urlPrefixToRfc } from '@config/constants'
import { AcceptLanguageUtils, LANGUAGE_HEADER } from '@core/i18n'
import { CORRELATION_ID_HEADER, DRAFT_MODE_HEADER } from '@config/constants'

export type BffFetchOptions = RequestInit & {
  /** Signed draft header token; set only by the server wrapper for the preview route. */
  draftToken?: string
  /** Resolved variant headers (e.g. X-Data-Source). Set by server-side callers from the URL
   *  [variant] segment and by the client from the active pathname. When absent the BFF defaults
   *  to the default data source. */
  variantHeaders?: Record<string, string>
}

/** A BFF read. Longer than the BFF's own wait on a platform that hangs: a token request (10 s), then a query (7 s). */
export const BFF_READ_TIMEOUT_MS = 20_000
/**
 * A BFF write. Longer than the slowest cart write (39 s): giving up first would tell the shopper it failed while it
 * still goes through. A payment start is the exception: when nearly every platform call in it hangs, it can take longer.
 */
export const BFF_WRITE_TIMEOUT_MS = 60_000

type HeadersInput =
  | Headers
  | Record<string, string>
  | [string, string][]
  | undefined

function normalizeHeaders(headers: HeadersInput): Record<string, string> {
  if (headers == null) {
    return {}
  }
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries())
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers)
  }
  return { ...headers }
}

function isSafeOrigin(url: string): boolean {
  try {
    const expectedUrl = process.env.NEXT_PUBLIC_BFF_EXTERNAL_URL
    if (!expectedUrl) {
      return false
    }

    const urlObj = new URL(url)
    const expectedUrlObj = new URL(expectedUrl)

    return urlObj.origin === expectedUrlObj.origin
  } catch {
    return false
  }
}

/** Waits for the body too: one that stalls after the headers must meet the timeout, not the caller's `json()`. */
async function fetchWhole(input: Request, init: RequestInit) {
  const response = await fetch(input, init)
  await response.clone().arrayBuffer()
  return response
}

/**
 * Fetch wrapper for BFF requests
 * Handles data source headers and language headers
 *
 * @param baseUrl - Base URL for the BFF (determined by caller)
 * @param path - API path (e.g., 'navigation/getNavigation')
 * @param options - Fetch options (headers, body, etc.)
 * @param locale - Locale to send in header (should come from context)
 * @param correlationId - Correlation ID propagated to BFF when provided (for trace continuity)
 */
export async function bffFetch(
  baseUrl: string,
  path: string,
  options?: BffFetchOptions,
  locale?: string,
  correlationId?: string
): Promise<Response> {
  const base = baseUrl.replace(/\/+$/, '') // no trailing slash so base + path never has double slash
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = `${base}${normalizedPath}`

  // Convert URL prefix back to RFC format for BFF
  const rfcLocale = locale ? urlPrefixToRfc(locale) : I18N_CONFIG.defaultLocale
  // Build Accept-Language header using the utility
  const acceptLanguageHeader =
    AcceptLanguageUtils.buildClientAcceptLanguageHeader(rfcLocale)

  const shouldIncludeCredentials = isSafeOrigin(url)

  // Variant headers are always explicit: server renders get them from the [variant] URL
  // segment (via bff-fetch-server → getRequestVariant → variantHeaders); client renders
  // get them from usePathname() via bff-fetch-client. When absent, the BFF falls
  // back to its own default — correct for clean public URLs.
  const headersFromVariant = options?.variantHeaders ?? {}

  const defaultOptions: BffFetchOptions = {
    ...options,
    ...(shouldIncludeCredentials && { credentials: 'include' }),
    headers: {
      'Content-Type': 'application/json',
      [LANGUAGE_HEADER]: acceptLanguageHeader,
      ...headersFromVariant,
      ...(correlationId && { [CORRELATION_ID_HEADER]: correlationId }),
      ...(options?.draftToken && {
        [DRAFT_MODE_HEADER]: options.draftToken,
      }),
      ...normalizeHeaders(options?.headers),
    },
  }

  const isRead = /^(GET|HEAD)$/i.test(options?.method ?? 'GET')
  const timeout = AbortSignal.timeout(
    isRead ? BFF_READ_TIMEOUT_MS : BFF_WRITE_TIMEOUT_MS
  )
  // The timeout goes on a Request: Next sends identical reads of one render once only when the options carry no
  // signal. A caller's own signal opts out of that, and AbortSignal.any needs Safari 17.4 or Chrome 116.
  const init = options?.signal
    ? { ...defaultOptions, signal: AbortSignal.any([options.signal, timeout]) }
    : defaultOptions
  const request = new Request(url, { ...init, signal: timeout })
  // Node holds a Request's signal weakly: garbage collected during the wait, it never aborts the fetch or its body.
  // The wait for both ends here either way.
  const timedOut = new Promise<never>((_, reject) =>
    timeout.addEventListener('abort', () => reject(request.signal.reason))
  )
  try {
    return await Promise.race([fetchWhole(request, init), timedOut])
  } catch (error) {
    // Read as a BFF that cannot be reached (bff-unreachable-error.ts), like a connection that times out
    throw timeout.aborted
      ? new Error('BFF request timed out', { cause: { code: 'ETIMEDOUT' } })
      : error
  }
}

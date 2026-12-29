'use server'

import { bffFetch as baseBffFetch, type BffFetchOptions } from './bff-fetch'
import { getBffServerUrl } from './bff-utils-server'
import { getLocale } from 'next-intl/server'
import { logger } from '@/lib/logger'
import { getDraftModeHeaderValue } from '@/lib/draft-mode'
import { getRequestVariant } from '@/lib/request-context/variant'
import { variantHeaders } from '@/lib/variant/variant-key'
import {
  BffUnreachableError,
  getNetworkErrorCode,
  isBffUnreachableCode,
} from '../utils/bff-unreachable-error'

/** Longer than any cached answer is kept: a read with it gets the stored answer, however old. */
const LAST_GOOD_REVALIDATE_SECONDS = 365 * 24 * 60 * 60

/** The BFF failed to answer (a 404 is an answer): down, failing or refusing for the rate limit. */
const isFailure = ({ status }: Response) => status === 429 || status >= 500

/**
 * Server-side BFF client
 *
 * Provides a fetch wrapper that:
 * - Uses the internal BFF URL (NEXT_BFF_INTERNAL_URL)
 * - Automatically gets the current locale from next-intl server context
 * - Reads variant from request context (set by initRouteContext in the [variant]/[locale] layout)
 * - Logs network errors only (BFF never sees these: connection refused, timeout, etc.)
 *   and rethrows connection failures as BffUnreachableError.
 *   For 4xx/5xx the BFF already logs; callers can throw or handle as needed.
 *
 * Correlation ID is NOT forwarded here — by design.
 * Server-side BFF calls are either ISR-cached (no per-user request) or shared config
 * fetches (store config, nav, layout). Neither needs user-scoped tracing; the BFF
 * generates its own ID for those. Reading headers()/cookies() to extract a client ID
 * would also opt every caller into dynamic rendering, defeating revalidate = 3600.
 * User-scoped correlation IDs live in useBffFetchClient (client side).
 * Exception: per-user calls on dynamic routes (checkout guard, auth session) use
 * createBffFetchWithCookies, which forwards cookies and the correlation ID.
 *
 * @param opts.locale - Locale override when not using next-intl context (e.g. i18n/request.ts).
 * @param opts.isDraft - Controls draft header:
 *   false (default) → no draft header (ISR-safe)
 *   true → add draft header (preview route only)
 * @param opts.logger - Logger for failed calls (default `logger`); per-user callers pass `getRequestLogger()`.
 */
export async function createBffFetchServer(opts?: {
  locale?: string
  isDraft?: boolean
  logger?: typeof logger
}) {
  const [effectiveLocale, baseUrl] = await Promise.all([
    opts?.locale || getLocale(),
    getBffServerUrl(),
  ])
  // Resolve variant context once at construction time. getRequestVariant() reads
  // ALS / React-cache which are both request-scoped and fixed from this point on.
  // Resolving here (rather than per-fetch) means variantHeaders() errors surface
  // immediately instead of being swallowed by the per-fetch catch block.
  const requestVariant = getRequestVariant()
  const resolvedVariantHeaders =
    requestVariant !== undefined ? variantHeaders(requestVariant) : undefined
  const log = opts?.logger ?? logger

  return {
    fetch: async (path: string, options?: RequestInit) => {
      try {
        const extraOpts: Partial<BffFetchOptions> = {}
        if (resolvedVariantHeaders != null) {
          extraOpts.variantHeaders = resolvedVariantHeaders
        }
        if (opts?.isDraft === true) {
          extraOpts.draftToken = getDraftModeHeaderValue()
        }
        const send = (init?: RequestInit) =>
          baseBffFetch(
            baseUrl,
            path,
            { ...init, ...extraOpts },
            effectiveLocale
          )
        // A page rendered for the page cache waits for fresh data instead of the stored answer: on a failure, read it
        const readLastGood = options?.next?.revalidate
          ? () =>
              send({
                ...options,
                next: {
                  ...options.next,
                  revalidate: LAST_GOOD_REVALIDATE_SECONDS,
                },
              })
          : undefined
        let response: Response
        try {
          response = await send(options)
        } catch (error) {
          if (!readLastGood) {
            throw error
          }
          log.warn(
            { path, bffUrl: baseUrl, code: getNetworkErrorCode(error) },
            'BFF request failed, reading the stored answer'
          )
          return await readLastGood()
        }
        return readLastGood && isFailure(response)
          ? await readLastGood()
          : response
      } catch (error) {
        const code = getNetworkErrorCode(error)
        const unreachable = isBffUnreachableCode(code)
        log.error(
          {
            path,
            bffUrl: baseUrl,
            code,
            error: error instanceof Error ? error.message : String(error),
          },
          unreachable ? 'BFF unreachable' : 'BFF request failed'
        )
        if (unreachable) {
          throw new BffUnreachableError(baseUrl, code, { cause: error })
        }
        throw error
      }
    },
  }
}

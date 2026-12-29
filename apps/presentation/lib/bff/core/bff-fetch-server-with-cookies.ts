import {
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
  CORRELATION_ID_HEADER,
  INTERNAL_SECRET_HEADER,
  SESSION_COOKIE_NAME,
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
  WISHLIST_ID_COOKIE_PREFIX_GUEST,
  WISHLIST_ID_COOKIE_PREFIX_LOGGED,
} from '@config/constants'
import { createBffFetchServer } from './bff-fetch-server'
import { readInternalSecret } from './internal-secret'
import {
  getCorrelationId,
  getRequestLogger,
  isSyntheticRequest,
} from '@/lib/logger/logger-context'
import type { BffFetchClient } from '../types'

export type RequestCookie = { name: string; value: string }

// The shopper's session (one encrypted cookie)
const BFF_COOKIE_NAMES = [SESSION_COOKIE_NAME]
const BFF_COOKIE_PREFIXES = [
  CART_ID_COOKIE_PREFIX_GUEST,
  CART_ID_COOKIE_PREFIX_LOGGED,
  WISHLIST_ID_COOKIE_PREFIX_GUEST,
  WISHLIST_ID_COOKIE_PREFIX_LOGGED,
]

function isBffCookie({ name }: RequestCookie): boolean {
  return (
    BFF_COOKIE_NAMES.includes(name) ||
    BFF_COOKIE_PREFIXES.some((prefix) => name.startsWith(prefix))
  )
}

/** Per-user server BFF client: forwards the BFF's own cookies, the correlation id and the synthetic-traffic marker. */
export async function createBffFetchWithCookies(
  requestCookies: RequestCookie[]
): Promise<BffFetchClient> {
  const cookieHeader = requestCookies
    .filter(isBffCookie)
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ')

  const [baseClient, correlationId, synthetic] = await Promise.all([
    getRequestLogger().then((logger) => createBffFetchServer({ logger })),
    getCorrelationId(),
    isSyntheticRequest(),
  ])

  const internalSecret = readInternalSecret()

  return {
    fetch: (path, options) => {
      const bffHeaders = new Headers(options?.headers)
      bffHeaders.set('Cookie', cookieHeader)
      bffHeaders.set(CORRELATION_ID_HEADER, correlationId)
      if (synthetic) {
        bffHeaders.set(SYNTHETIC_TRAFFIC_HEADER, SYNTHETIC_TRAFFIC_VALUE)
      }
      // createBffFetchServer sets it too, for every server call. Set here as well so that a per-shopper call keeps it
      // whatever client it is built on
      if (internalSecret) {
        bffHeaders.set(INTERNAL_SECRET_HEADER, internalSecret)
      }

      return baseClient.fetch(path, { ...options, headers: bffHeaders })
    },
  }
}

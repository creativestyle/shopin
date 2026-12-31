import { retryingFetch } from '@core/integration-kit'
import {
  COMMERCETOOLS_QUERY_TIMEOUT_MS,
  COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS,
  COMMERCETOOLS_TIMEOUT_MS,
} from './client'

/** A commercetools read: GET or HEAD, or a Product Search query, which is a POST that changes nothing. */
export function isCommercetoolsRead(
  url: string,
  init?: Parameters<typeof fetch>[1]
): boolean {
  const method = (init?.method ?? 'GET').toUpperCase()
  return (
    method === 'GET' ||
    method === 'HEAD' ||
    (method === 'POST' && new URL(url).pathname.endsWith('/products/search'))
  )
}

const ID_OR_KEY =
  /^(key=.+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i

/** The call's timeout, by its type. A read whose path ends in no id or key gets the longer query value. */
export function commercetoolsTimeoutMs(
  url: string,
  init?: Parameters<typeof fetch>[1]
): number {
  if (!isCommercetoolsRead(url, init)) {
    return COMMERCETOOLS_TIMEOUT_MS
  }
  return ID_OR_KEY.test(new URL(url).pathname.split('/').pop() ?? '')
    ? COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS
    : COMMERCETOOLS_QUERY_TIMEOUT_MS
}

/**
 * Fails an error answer that is not JSON (a proxy's HTML page) as a failed parse. `@commercetools/ts-client` 5 keeps
 * its status instead, so a proxy's 404 would read as a cart that is gone, and its 400 as an order refused for good.
 */
export const jsonErrors =
  (send: typeof fetch): typeof fetch =>
  async (url, init) => {
    const response = await send(url, init)
    const text = response.ok ? '' : await response.clone().text()
    if (text) {
      JSON.parse(text)
    }
    return response
  }

const retryingApiFetch = jsonErrors(retryingFetch(isCommercetoolsRead))

/** The API host's fetch: reads retried (`retryingFetch`), one timeout over all attempts and the body. */
export const apiHttpClient: typeof fetch = (url, init) =>
  retryingApiFetch(url, {
    ...init,
    signal: AbortSignal.timeout(commercetoolsTimeoutMs(String(url), init)),
  })

const retryingTokenFetch = jsonErrors(retryingFetch(() => true))

/**
 * The client-credentials token flow's fetch: asking for a token changes nothing, so it is retried as a read. The
 * flow takes no `timeout` of its own and would turn an abort into an error without its name, so the timeout goes on
 * here, as the cause of a plain error, which the client passes through as is.
 */
export const tokenHttpClient: typeof fetch = (url, init) =>
  retryingTokenFetch(url, {
    ...init,
    signal: AbortSignal.timeout(COMMERCETOOLS_TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw (error as Error | null)?.name === 'TimeoutError'
      ? new Error('commercetools token request timed out', { cause: error })
      : error
  })

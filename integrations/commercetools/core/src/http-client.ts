import { retryingFetch } from '@core/integration-kit'
import { COMMERCETOOLS_TIMEOUT_MS } from './client'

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

/** The API host's fetch: reads retried (`retryingFetch`), inside the client's own timeout. */
export const apiHttpClient = retryingFetch(isCommercetoolsRead)

const retryingTokenFetch = retryingFetch(() => true)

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

import type { PortError } from '@core/integration-kit'

/**
 * What a commercetools API error means for the shopper (the port's `errors`). commercetools answers with an HTTP
 * status and, for some, an OAuth `error` or a message:
 * - 400: the request caused it (a page beyond the searchable range, a value the platform refuses): 400.
 * - 401: the shopper's token expired or was revoked: 401, which the BFF renews.
 * - 403 for a token of the wrong grant ("Resource Owner Password Credentials Grant", an anonymous token on a
 *   customer-only endpoint): 403. Any other 403 (the API client lacks a scope): 502, the shop's setup, not the shopper.
 * - 404, 409: as they are.
 * - 500, 502: 502; 503: 503; 504: 504.
 * - The SDK's `HttpError` without a status: the token request (a server or shopper token) got an answer that is not
 *   commercetools' JSON, an outage page or `{}` from a proxy; the SDK takes the status from that body only
 *   (@commercetools/ts-client, `executeRequest`), so the HTTP status is lost: 502, the platform answered unusably.
 * - The SDK's network failure on an API call (fetch's own error inside the SDK's): 504 when the request was aborted
 *   or timed out (also a connection timeout code), 503 when fetch failed on the connection (its error has a `cause`
 *   with a system `code`). The token request's failed connection is fetch's error as it is, which the BFF translates.
 * Anything else (a bug) is left to the BFF.
 */
export function commercetoolsErrorMeaning(
  error: unknown
): PortError | undefined {
  const e = error as {
    name?: unknown
    statusCode?: unknown
    body?: { statusCode?: unknown; message?: unknown }
    message?: unknown
  }
  const status = [e?.statusCode, e?.body?.statusCode].find(
    (s): s is number => typeof s === 'number'
  )
  if (status === undefined) {
    const network = sdkNetworkFailure(error)
    if (network) {
      return network
    }
    return e?.name === 'HttpError' ? { status: 502 } : undefined
  }
  const text = [e?.message, e?.body?.message]
    .filter((m): m is string => typeof m === 'string')
    .join(' ')
  switch (status) {
    case 400:
      return { status: 400 }
    case 401:
      return { status: 401 }
    case 403:
      return text.includes('Resource Owner Password Credentials Grant')
        ? { status: 403 }
        : { status: 502, message: 'The platform refused the request' }
    case 404:
      return { status: 404 }
    case 409:
      return { status: 409 }
    case 500:
    case 502:
      return { status: 502 }
    case 503:
      return { status: 503 }
    case 504:
      return { status: 504 }
    default:
      return undefined
  }
}

/** Connection errors that mean the platform did not answer in time (Node's and undici's codes). */
const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'ECONNABORTED',
  'UND_ERR_CONNECT_TIMEOUT',
])

/**
 * The SDK's network failure on an API call, with fetch's own error inside: an aborted or timed-out request (an
 * `HttpError` without a status) or a failed connection (`{ error: NetworkError }`). 504 aborted or timed out, 503 the
 * connection failed; else undefined.
 */
function sdkNetworkFailure(error: unknown): PortError | undefined {
  type Sdk = { code?: unknown; error?: unknown }
  const outer = (error as { error?: Sdk })?.error
  const sdk = outer?.code === 'NetworkError' ? outer : (error as Sdk)
  const fetchError = sdk?.error as
    | { name?: unknown; cause?: { code?: unknown } }
    | undefined
  if (
    fetchError?.name === 'AbortError' ||
    fetchError?.name === 'TimeoutError'
  ) {
    return { status: 504 }
  }
  const code = fetchError?.cause?.code
  if (sdk?.code !== 'NetworkError' || typeof code !== 'string') {
    return undefined
  }
  return { status: TIMEOUT_CODES.has(code) ? 504 : 503 }
}

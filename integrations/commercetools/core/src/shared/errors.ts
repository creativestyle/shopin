import type { PortError } from '@core/integration-kit'

/**
 * What a commercetools API error means for the shopper (the port's `errors`): its HTTP status, 403 of a wrong grant
 * kept, any other 403 → 502. The SDK's `HttpError` without a status (a token answer that is not JSON) → 502.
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

import type { ClassifyError, PortErrorKind } from '@core/integration-kit'

/**
 * What the commercetools client throws: an error with the answer's `statusCode`; with no answer, `statusCode` 0
 * wrapped as `{ error }`, with the cause (the abort, or the parse failure) as its own `error`.
 */
type ClientError = {
  statusCode?: unknown
  error?: unknown
  body?: { name?: unknown; errors?: { code?: unknown; message?: unknown }[] }
}

/** Product Search refuses paging past its first 10 000 results with InvalidInput. */
const isBeyondSearchWindow = (body: ClientError['body']) =>
  body?.errors?.some(
    (e) =>
      e.code === 'InvalidInput' && /offset|pagination/i.test(String(e.message))
  ) ?? false

/**
 * commercetools' failures as the shop answers them. Anything else stays as it is: 401/403 for the session
 * handling, and a rejection of a call our own code got wrong, which answers 500.
 */
const STATUS_KINDS: Partial<Record<number, PortErrorKind>> = {
  409: 'conflict',
  429: 'rate-limited',
  503: 'unavailable',
  504: 'timeout',
}

export const classifyCommercetoolsError: ClassifyError = (error) => {
  const source =
    typeof error === 'object' && error !== null && !('statusCode' in error)
      ? ((error as { error?: unknown }).error ?? error)
      : error
  // What fetch throws when the auth host (called directly) gave no answer
  if (source instanceof TypeError && source.message === 'fetch failed') {
    return 'unavailable'
  }
  if (typeof source !== 'object' || source === null) {
    return undefined
  }
  // A call aborted by its timeout outside the client's own (the token host, called with a signal), bare or as the
  // cause of the error the server client's token flow throws for it
  const aborted = [source, (source as { cause?: unknown }).cause].some((e) =>
    /^(AbortError|TimeoutError)$/.test(String((e as Error)?.name))
  )
  if (aborted) {
    return 'timeout'
  }
  const { statusCode, error: cause, body } = source as ClientError
  // An answer that isn't JSON (a proxy's HTML error page): the client fails to parse it before it reads the
  // status, bare on the token host and as the cause of a status-0 error on the API host
  if (source instanceof SyntaxError || cause instanceof SyntaxError) {
    return 'bad-gateway'
  }
  if (/abort|timeout/i.test(String(body?.name))) {
    return 'timeout'
  }
  if (statusCode === 0) {
    return 'unavailable'
  }
  if (typeof statusCode !== 'number') {
    return undefined
  }
  // Only a missing resource: a wrong project key also answers 404, with code General
  if (statusCode === 404) {
    return body?.errors?.some((e) => e.code === 'ResourceNotFound')
      ? 'not-found'
      : undefined
  }
  if (STATUS_KINDS[statusCode]) {
    return STATUS_KINDS[statusCode]
  }
  if (statusCode >= 500) {
    return 'bad-gateway'
  }
  return statusCode === 400 && isBeyondSearchWindow(body)
    ? 'bad-request'
    : undefined
}

/**
 * A failed call that may still have landed: no answer, a timeout or a 5xx. Never a refusal (4xx, a 429 included),
 * and never an API Extension's failure, which fails the whole call whatever its status.
 */
export const mayHaveLanded = (error: unknown): boolean => {
  const kind = classifyCommercetoolsError(error)
  const extension = (error as ClientError | null)?.body?.errors?.some((e) =>
    String(e.code).startsWith('Extension')
  )
  return (
    (kind === 'unavailable' || kind === 'timeout' || kind === 'bad-gateway') &&
    !extension
  )
}

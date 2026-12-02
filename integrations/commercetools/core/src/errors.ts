import type { ClassifyError, PortErrorKind } from '@core/integration-kit'

/**
 * What the commercetools client throws: an error with the answer's `statusCode`; with no answer, `statusCode` 0
 * wrapped as `{ error }`, or for a timeout the abort as `body`.
 */
type ClientError = {
  statusCode?: unknown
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
  404: 'not-found',
  409: 'conflict',
  429: 'unavailable',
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
  const { statusCode, body } = source as ClientError
  if (/abort|timeout/i.test(String(body?.name))) {
    return 'timeout'
  }
  if (statusCode === 0) {
    return 'unavailable'
  }
  if (typeof statusCode !== 'number') {
    return undefined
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

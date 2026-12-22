/** An error in words that carry no request: the SDK's messages hold the request's headers. */
export function describeError(error: unknown): string {
  const { name, message, errors } = (error ?? {}) as {
    name?: unknown
    message?: unknown
    errors?: unknown
  }
  if (Array.isArray(errors)) {
    return `${errors.length} errors (listed above)`
  }
  if (name === 'AccessTokenInvalid') {
    return 'Contentful rejected the management token'
  }
  if (name === 'NotFound') {
    return 'Contentful has no such space or environment: check CONTENTFUL_SPACE and CONTENTFUL_ENVIRONMENT in .env'
  }
  if (typeof message === 'string' && !message.trimStart().startsWith('{')) {
    return message
  }
  return typeof name === 'string' ? name : 'unknown error'
}

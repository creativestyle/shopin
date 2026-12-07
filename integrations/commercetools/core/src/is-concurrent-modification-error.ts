/**
 * Checks if an error is commercetools refusing an update made with a stale version: another update of the same
 * resource was answered first. Reading the resource again and resending the update is safe.
 */
export function isConcurrentModificationError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false
  }
  const { statusCode, body } = error as {
    statusCode?: unknown
    body?: { errors?: { code?: unknown }[] }
  }
  return (
    statusCode === 409 &&
    (body?.errors?.some((e) => e.code === 'ConcurrentModification') ?? false)
  )
}

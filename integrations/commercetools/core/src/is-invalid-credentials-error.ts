/**
 * Checks if an error is commercetools refusing a sign-in through the API (`login`, `me/login`) for a wrong e-mail or
 * password: 400 with an `InvalidCredentials` error code.
 */
export function isInvalidCredentialsError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false
  }
  const { statusCode, body } = error as {
    statusCode?: unknown
    body?: { errors?: { code?: unknown }[] }
  }
  return (
    statusCode === 400 &&
    (body?.errors?.some((e) => e.code === 'InvalidCredentials') ?? false)
  )
}

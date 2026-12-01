/**
 * The storefront's origin (`FRONTEND_URL`). Outside production it defaults to the local storefront; in production a
 * request that needs it (a link back to the storefront) fails while it is unset.
 */
export function frontendUrl(
  env: Record<string, string | undefined> = process.env
): string {
  const url = env.FRONTEND_URL?.trim()
  if (url) {
    return url
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('BFF: FRONTEND_URL is not set')
  }
  return 'http://localhost:3000'
}

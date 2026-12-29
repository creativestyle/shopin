/**
 * Whether NEXT_SERVER_ACTIONS_ENCRYPTION_KEY is set. Throws on a value Next could not use: Next itself would fail only
 * during a request. The caller passes the value, because next.config.ts, which cannot load `server-only`, checks it too.
 */
export function hasServerActionsKey(value: string | undefined): boolean {
  if (!value) {
    return false
  }
  const bytes = Buffer.from(value, 'base64')
  if (
    ![16, 24, 32].includes(bytes.length) ||
    bytes.toString('base64') !== value
  ) {
    throw new Error(
      'NEXT_SERVER_ACTIONS_ENCRYPTION_KEY must be 16, 24 or 32 bytes in base64: openssl rand -base64 32'
    )
  }
  return true
}

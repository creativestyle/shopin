/**
 * Authentication cookie name constants
 */
export const CSRF_TOKEN_COOKIE_NAME = 'csrf_token'

/**
 * The one session cookie (HttpOnly, encrypted by the BFF): `<access expiry>_<auth id>.<encrypted session>`. The
 * expiry (seconds since epoch, 0 without an access token) and the auth integration it belongs to are not secret:
 * the storefront reads them to know whether the BFF could answer without refreshing; the BFF trusts only the
 * encrypted part. Integration ids hold no `_`.
 */
export const SESSION_COOKIE_NAME = 'session'

export function formatSessionCookie(
  accessExpiresAtSeconds: number,
  authId: string,
  encrypted: string
): string {
  return `${Math.max(0, Math.floor(accessExpiresAtSeconds))}_${authId}.${encrypted}`
}

export function parseSessionCookie(
  value: string
):
  | { accessExpiresAtSeconds: number; authId: string; encrypted: string }
  | undefined {
  const dot = value.indexOf('.')
  const [expiry, authId, ...rest] = value.slice(0, Math.max(dot, 0)).split('_')
  const accessExpiresAtSeconds = Number(expiry)
  if (
    dot <= 0 ||
    !authId ||
    rest.length ||
    !Number.isInteger(accessExpiresAtSeconds)
  ) {
    return undefined
  }
  return { accessExpiresAtSeconds, authId, encrypted: value.slice(dot + 1) }
}

/**
 * Whether a session cookie carries an access token the BFF can use without refreshing it: a live one, of the auth
 * integration the request uses (`authId`; leave it out when every request has the same).
 */
export function hasLiveAccessToken(
  value: string,
  authId?: string,
  nowMs = Date.now()
) {
  const parsed = parseSessionCookie(value)
  return (
    !!parsed &&
    (authId === undefined || parsed.authId === authId) &&
    parsed.accessExpiresAtSeconds * 1000 > nowMs
  )
}

/**
 * CSRF token header name
 */
export const CSRF_TOKEN_HEADER_NAME = 'X-CSRF-Token'

/**
 * Refresh token max age in milliseconds (200 days)
 */
export const REFRESH_TOKEN_MAX_AGE = 200 * 24 * 60 * 60 * 1000

/**
 * How long a sign-in lasts at most, counted from the sign-in (SESSION_MAX_LIFETIME_HOURS): 30 days unless set, and
 * never longer than the session cookie
 */
export const SESSION_MAX_LIFETIME_DEFAULT_HOURS = 30 * 24
export const SESSION_MAX_LIFETIME_LIMIT_HOURS =
  REFRESH_TOKEN_MAX_AGE / (60 * 60 * 1000)

/**
 * CSRF token configuration
 */
export const CSRF_TOKEN_SIZE_BYTES = 32
export const CSRF_TOKEN_MAX_AGE_MS = 30 * 60 * 1000 // 30 minutes

/**
 * CSRF token encryption and signing configuration
 */
export const CSRF_TOKEN_CONFIG = {
  KEY_SIZE_BYTES: 32,
  SIGNING_ALGORITHM: 'HS256',
  ENCRYPTION_ALGORITHM: 'dir',
  ENCRYPTION_METHOD: 'A256GCM',
} as const

/**
 * Dependency injection token for access token provider
 */
export const ACCESS_TOKEN_TOKEN = 'ACCESS_TOKEN_TOKEN'

/**
 * Dependency injection token for the commerce session: the owner commerce acts for when the sign-in is not the
 * commerce platform's own (an outside identity provider, or its guests)
 */
export const COMMERCE_SESSION_TOKEN = 'COMMERCE_SESSION_TOKEN'

/**
 * Dependency injection token, fixed at start: whether the shop can serve a request without the commerce platform's
 * own sign-in (no sign-in at all, or one that is no platform's own), so commerce acts through its session owner
 */
export const OUTSIDE_SIGN_IN_TOKEN = 'OUTSIDE_SIGN_IN_TOKEN'

/**
 * TTL for email verification tokens (in minutes)
 */
export const EMAIL_TOKEN_TTL_MINUTES = 60

/**
 * TTL for password reset tokens (in minutes)
 */
export const PASSWORD_RESET_TOKEN_TTL_MINUTES = 60

/**
 * Password length limits, shared by registration, reset and change password
 */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

/**
 * JWT encryption and signing configuration
 */
export const JWT_CONFIG = {
  KEY_SIZE_BYTES: 32,
  SIGNING_ALGORITHM: 'HS256',
  ENCRYPTION_ALGORITHM: 'dir',
  ENCRYPTION_METHOD: 'A256GCM',
} as const

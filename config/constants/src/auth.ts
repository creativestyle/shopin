/**
 * Authentication cookie name constants
 */
export const CSRF_TOKEN_COOKIE_NAME = 'csrf_token'

/**
 * The one session cookie (HttpOnly, encrypted by the BFF): `<access expiry>.<encrypted session>`. The expiry
 * (seconds since epoch, 0 without an access token) is not secret: the storefront reads it to know whether the BFF
 * could answer without refreshing; the BFF trusts only the encrypted part.
 */
export const SESSION_COOKIE_NAME = 'session'

export function formatSessionCookie(
  accessExpiresAtSeconds: number,
  encrypted: string
): string {
  return `${Math.max(0, Math.floor(accessExpiresAtSeconds))}.${encrypted}`
}

export function parseSessionCookie(
  value: string
): { accessExpiresAtSeconds: number; encrypted: string } | undefined {
  const dot = value.indexOf('.')
  const accessExpiresAtSeconds = Number(value.slice(0, dot))
  if (dot <= 0 || !Number.isInteger(accessExpiresAtSeconds)) {
    return undefined
  }
  return { accessExpiresAtSeconds, encrypted: value.slice(dot + 1) }
}

/** Whether a session cookie carries an access token the BFF can use without refreshing it. */
export function hasLiveAccessToken(value: string, nowMs = Date.now()) {
  const parsed = parseSessionCookie(value)
  return !!parsed && parsed.accessExpiresAtSeconds * 1000 > nowMs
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

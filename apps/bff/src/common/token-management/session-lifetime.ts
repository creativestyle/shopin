import {
  SESSION_MAX_LIFETIME_DEFAULT_HOURS,
  SESSION_MAX_LIFETIME_LIMIT_HOURS,
} from '@config/constants'

/** Injection token: how long a sign-in lasts at most, in ms */
export const SESSION_MAX_LIFETIME = 'SESSION_MAX_LIFETIME'

/** SESSION_MAX_LIFETIME_HOURS in ms; a wrong value stops the BFF at start. */
export function sessionMaxLifetime(hours: string | undefined): number {
  const value = hours?.trim() || String(SESSION_MAX_LIFETIME_DEFAULT_HOURS)
  if (
    !/^\d+$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > SESSION_MAX_LIFETIME_LIMIT_HOURS
  ) {
    throw new Error(
      `SESSION_MAX_LIFETIME_HOURS must be a whole number of hours from 1 to ${SESSION_MAX_LIFETIME_LIMIT_HOURS}, not "${value}". Fix it in .env or the environment, or leave it empty for ${SESSION_MAX_LIFETIME_DEFAULT_HOURS}.`
    )
  }
  return Number(value) * 60 * 60 * 1000
}

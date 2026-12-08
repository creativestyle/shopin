import { setCapped } from '@integrations/mock-core'

// The mock sends no e-mail: the latest reset token per address waits here
const resetTokens = new Map<string, string>()

const inboxKey = (email: string) => email.trim().toLowerCase()

/** Puts a password reset mail into the mock inbox; a newer one replaces the last. */
export function mailPasswordReset(email: string, token: string) {
  resetTokens.delete(inboxKey(email))
  setCapped(resetTokens, inboxKey(email), token)
}

/** The token of the latest password reset mail to `email`, if one was sent; like a real inbox, it keeps the mail once used. */
export function readPasswordResetMail(email: string): string | undefined {
  return resetTokens.get(inboxKey(email))
}

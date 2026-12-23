'use client'

import { sanitizeReturnTo } from '@/lib/return-to'

const RETURN_TO_KEY = 'social-sign-in-return-to'

/** Where to go after the social sign-in this tab starts; the provider sends the shopper back without it. */
export function rememberSocialSignInReturnTo(returnTo: string | null): void {
  try {
    if (returnTo) {
      sessionStorage.setItem(RETURN_TO_KEY, returnTo)
    } else {
      sessionStorage.removeItem(RETURN_TO_KEY)
    }
  } catch {
    // Storage unavailable: the sign-in lands on the account
  }
}

/** The page the social sign-in started from asked to return to, once; none when it asked nothing. */
export function takeSocialSignInReturnTo(): string | null {
  try {
    const returnTo = sessionStorage.getItem(RETURN_TO_KEY)
    sessionStorage.removeItem(RETURN_TO_KEY)
    return sanitizeReturnTo(returnTo)
  } catch {
    return null
  }
}

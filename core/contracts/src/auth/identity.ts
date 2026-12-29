/**
 * Who signed in, as any auth integration reports it. The BFF links it to the commerce customer; nothing here is
 * specific to a provider.
 */
export interface Identity {
  /** The identity provider, e.g. `mock`, or the id of an outside sign-in integration. */
  provider: string
  /** The person's stable id at that provider. */
  subject: string
  email: string
  emailVerified: boolean
  firstName?: string
  lastName?: string
}

/** An unverified address is never stored on a customer: one at this domain stands in, which nobody can own (RFC 2606). */
export const UNVERIFIED_EMAIL_DOMAIN = 'unverified.invalid'

/** Whether an address is such a stand-in. */
export const isUnverifiedStandIn = (email: string) =>
  email.trim().toLowerCase().endsWith(`@${UNVERIFIED_EMAIL_DOMAIN}`)

/**
 * A platform's own sign-in may bring the customer's commerce session with it (the guest session taken over).
 * The BFF accepts it only from an auth integration whose descriptor requires the active commerce.
 */
export interface CommerceHandover {
  customerId: string
}

/** What an auth integration's sign-in returns. Provider tokens are kept, encrypted, in the session cookie only. */
export interface SignInResult {
  success: boolean
  statusCode?: number
  identity: Identity
  accessToken?: string
  refreshToken?: string
  expiresIn?: number
  handover?: CommerceHandover
}

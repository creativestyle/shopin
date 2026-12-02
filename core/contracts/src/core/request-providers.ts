import type { SupportedLocale } from '@config/constants'

/**
 * The current request's language, as the BFF hands it to an integration's services.
 */
export interface LanguageProvider {
  getCurrentLanguage(): SupportedLocale
}

/**
 * The current shopper's access token and sign-in state, as the BFF hands them to an integration's services.
 */
export interface TokenProvider {
  getAccessToken(): Promise<string | undefined>
  getAuthStatus(): Promise<boolean | undefined>
}

/** Whom commerce acts for: a linked customer, or a guest by an anonymous id. */
export type CommerceOwner = { customerId: string } | { anonymousId: string }

/**
 * The owner from the BFF session, set only when the sign-in is not the commerce platform's own (an outside
 * identity provider, or its guests); the platform's own sign-in acts with its token instead. Commerce takes the
 * owner from here only, never from a request.
 */
export interface CommerceSession {
  getOwner(): Promise<CommerceOwner | undefined>
}

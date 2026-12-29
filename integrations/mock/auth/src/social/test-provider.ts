import { createHash, randomBytes } from 'crypto'
import type { SocialProvider } from '@core/contracts/auth/social-sign-in'
import { setCapped } from '@integrations/mock-core'

/** Set to `true` to offer the test provider: for test stacks only, never a public demo. */
export const MOCK_AUTH_TEST_PROVIDER = 'MOCK_AUTH_TEST_PROVIDER'

/** A pretend social provider: its consent page, served by the mock on the BFF, lets anyone claim any e-mail address. */
export const TEST_PROVIDER: SocialProvider = {
  id: 'test-provider',
  name: 'Test Provider',
  logo: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#374151" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>'
  )}`,
}

/** What the shopper chose on the consent page. */
export interface TestConsent {
  email: string
  emailVerified: boolean
  firstName?: string
  lastName?: string
}

interface Grant extends TestConsent {
  redirectUri: string
  expiresAt: number
}

const TTL_MS = 10 * 60 * 1000

// The provider's own memory, in the BFF like the rest of the mock: sign-ins waiting for consent, and one-time codes
const waiting = new Map<string, { redirectUri: string; expiresAt: number }>()
const grants = new Map<string, Grant>()

/** The person's stable id at the test provider: one per e-mail address, whatever its case. */
export const testSubject = (email: string) =>
  createHash('sha256').update(email.trim().toLowerCase()).digest('hex')

/** A sign-in waits for the shopper's consent; the page names it by its state only, never by where it returns. */
export function awaitConsent(state: string, redirectUri: string) {
  setCapped(waiting, state, { redirectUri, expiresAt: Date.now() + TTL_MS })
}

/** Whether a sign-in with this state waits for consent. */
export const isAwaitingConsent = (state: string) => !!liveWaiting(state)

function liveWaiting(state: string) {
  const entry = waiting.get(state)
  return entry && entry.expiresAt >= Date.now() ? entry : undefined
}

/**
 * The shopper's answer on the consent page: where the provider sends them back, with a one-time code for their
 * choice, or with `error=access_denied` when they cancelled. None for a sign-in that is not waiting.
 */
export function answerConsent(
  state: string,
  consent: TestConsent | 'cancelled'
): string | undefined {
  const entry = liveWaiting(state)
  waiting.delete(state)
  if (!entry) {
    return undefined
  }
  const back = new URL(entry.redirectUri)
  back.searchParams.set('state', state)
  if (consent === 'cancelled') {
    back.searchParams.set('error', 'access_denied')
    return back.href
  }
  const code = randomBytes(24).toString('base64url')
  setCapped(grants, code, {
    ...consent,
    redirectUri: entry.redirectUri,
    expiresAt: Date.now() + TTL_MS,
  })
  back.searchParams.set('code', code)
  return back.href
}

/** The consent a code stands for, once, and only for the redirect URI it was given to. */
export function redeemCode(
  code: string,
  redirectUri: string
): TestConsent | undefined {
  const grant = grants.get(code)
  grants.delete(code)
  if (
    !grant ||
    grant.expiresAt < Date.now() ||
    grant.redirectUri !== redirectUri
  ) {
    return undefined
  }
  const { email, emailVerified, firstName, lastName } = grant
  return { email, emailVerified, firstName, lastName }
}

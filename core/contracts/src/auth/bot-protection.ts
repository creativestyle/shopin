/** What a challenge is solved for. Letters, digits and underscores only: a vendor may take it as its own action name. */
export const BOT_PROTECTED_ACTIONS = [
  'login',
  'register',
  'forgot_password',
  'resend_verification_email',
] as const

export type BotProtectedAction = (typeof BOT_PROTECTED_ACTIONS)[number]

/** The `reason` of the 400 that asks for a (new) challenge; the same for a known and an unknown address. */
export const CHALLENGE_REQUIRED = 'challengeRequired'

/** The bot protection port's service. */
export interface BotProtectionService {
  /**
   * True only for a token issued for this action, still fresh and never accepted before; no token is false (the mock,
   * which has no challenge to solve, lets it pass). A vendor whose answer does not name the action checks it another
   * way, e.g. a key per action. A vendor that cannot answer throws: never false, which means a bot.
   */
  verify(
    token: string | undefined,
    action: BotProtectedAction
  ): Promise<boolean>
}

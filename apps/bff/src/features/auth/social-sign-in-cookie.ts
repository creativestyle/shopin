import { Injectable, Scope } from '@nestjs/common'
import { z } from 'zod'
import { CookieService } from '../../common/storage/cookie.service'
import { TokenEncryptionService } from '../../common/token-management/token-encryption.service'

const COOKIE_NAME = 'social_sign_in'
const MAX_AGE_MS = 10 * 60 * 1000

const StartedSchema = z.object({
  state: z.string(),
  provider: z.string(),
  redirectUri: z.string(),
  verifier: z.string().optional(),
})
// Sealed with the session's key: the purpose tells the two apart
const SealedSchema = StartedSchema.extend({ purpose: z.literal(COOKIE_NAME) })

export type StartedSocialSignIn = z.infer<typeof StartedSchema>

/** The social sign-in a browser started, encrypted in a cookie of its own until the provider's answer comes back. */
@Injectable({ scope: Scope.REQUEST })
export class SocialSignInCookie {
  constructor(
    private readonly cookieService: CookieService,
    private readonly tokenEncryptionService: TokenEncryptionService
  ) {}

  async write(started: StartedSocialSignIn): Promise<void> {
    this.cookieService.setCookie(
      COOKIE_NAME,
      await this.tokenEncryptionService.encrypt(
        { ...started, purpose: COOKIE_NAME },
        MAX_AGE_MS
      ),
      this.cookieService.createCookieOptions(MAX_AGE_MS)
    )
  }

  /**
   * The started sign-in this answer `matches`, once: the cookie is cleared. An answer that does not match leaves it
   * waiting for its own; one that cannot be read (missing, expired, tampered with) is cleared.
   */
  async take(
    matches: (started: StartedSocialSignIn) => boolean
  ): Promise<StartedSocialSignIn | undefined> {
    const value = this.cookieService.getCookie(COOKIE_NAME)
    if (value === undefined) {
      return undefined
    }
    let started: StartedSocialSignIn | undefined
    try {
      started = StartedSchema.parse(
        SealedSchema.parse(await this.tokenEncryptionService.decrypt(value))
      )
    } catch {
      started = undefined
    }
    if (started && !matches(started)) {
      return undefined
    }
    this.cookieService.clearCookie(COOKIE_NAME)
    return started
  }
}

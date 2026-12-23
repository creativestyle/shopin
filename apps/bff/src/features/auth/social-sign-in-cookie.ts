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

  /** The started sign-in, once: the cookie is cleared. None when it is missing, expired or tampered with. */
  async take(): Promise<StartedSocialSignIn | undefined> {
    const value = this.cookieService.getCookie(COOKIE_NAME)
    if (value === undefined) {
      return undefined
    }
    this.cookieService.clearCookie(COOKIE_NAME)
    try {
      return StartedSchema.parse(
        SealedSchema.parse(await this.tokenEncryptionService.decrypt(value))
      )
    } catch {
      return undefined
    }
  }
}

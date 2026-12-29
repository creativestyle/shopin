import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Identity, SignInResult } from '@core/contracts/auth/identity'
import type { TokenFields } from '@core/contracts/auth/login'
import type { SocialProvider } from '@core/contracts/auth/social-sign-in'
import type { SocialSignInService } from '@core/contracts/core/data-source-interfaces'
import {
  MockSessionService,
  endSession,
  openSession,
  signedIn,
} from '@integrations/mock-core'
import {
  MOCK_AUTH_TEST_PROVIDER,
  TEST_PROVIDER,
  awaitConsent,
  redeemCode,
  testSubject,
} from './test-provider'

/** The mock's social sign-in: the test provider, offered only with MOCK_AUTH_TEST_PROVIDER=true. */
@Injectable()
export class MockSocialSignInService implements SocialSignInService {
  readonly providers: readonly SocialProvider[]

  constructor(
    config: ConfigService,
    private readonly sessionService: MockSessionService
  ) {
    this.providers =
      config.get<string>(MOCK_AUTH_TEST_PROVIDER) === 'true'
        ? [TEST_PROVIDER]
        : []
  }

  async start({
    provider,
    redirectUri,
    state,
  }: {
    provider: string
    redirectUri: string
    state: string
  }): Promise<{ url: string }> {
    this.requireOffered(provider)
    awaitConsent(state, redirectUri)
    // The consent page is the mock's own, on the BFF
    return {
      url: `mock-auth/social/consent?${new URLSearchParams({ state })}`,
    }
  }

  async complete(
    {
      provider,
      redirectUri,
      params,
    }: {
      provider: string
      redirectUri: string
      params: Record<string, string>
    },
    link: (identity: Identity) => Promise<string>
  ): Promise<SignInResult & TokenFields> {
    this.requireOffered(provider)
    const consent = params.code
      ? redeemCode(params.code, redirectUri)
      : undefined
    if (!consent) {
      throw new UnauthorizedException(
        'The test provider did not sign anyone in'
      )
    }
    const identity: Identity = {
      provider,
      subject: testSubject(consent.email),
      email: consent.email.trim(),
      emailVerified: consent.emailVerified,
      firstName: consent.firstName,
      lastName: consent.lastName,
    }
    // The shop decides whose account this is; the mock's own sign-in then signs that customer in
    const customerId = await link(identity)
    const { tokens } = openSession(customerId)
    const guestSessionId = await this.sessionService.getSessionId()
    if (guestSessionId) {
      signedIn(guestSessionId, customerId)
      endSession(guestSessionId)
    }
    return {
      success: true,
      ...tokens,
      identity,
      handover: { customerId },
    }
  }

  private requireOffered(provider: string) {
    if (!this.providers.some(({ id }) => id === provider)) {
      throw new NotFoundException('No such social provider')
    }
  }
}

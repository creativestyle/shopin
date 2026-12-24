import { Controller, Get, NotFoundException, Query, Res } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ENV_DEFAULTS } from '@config/constants'
import { readPasswordResetMail } from './password-reset-inbox'

/** Set to `true` to serve the mock inbox: for test stacks only, never a public demo. */
export const MOCK_AUTH_TEST_INBOX = 'MOCK_AUTH_TEST_INBOX'

/** The mails the mock would send, for tests; served only with mock auth and MOCK_AUTH_TEST_INBOX=true. */
@Controller('mock-auth/inbox')
export class MockInboxController {
  constructor(private readonly config: ConfigService) {}

  @Get('password-reset')
  passwordReset(
    @Res({ passthrough: true })
    res: { setHeader(name: string, value: string): void },
    @Query('email') email?: string
  ): { token: string } {
    // Anyone could read a reset token here, so only the exact value true serves it;
    // off, it is a bare 404 with no header an unknown route lacks
    if (
      (this.config.get<string>(MOCK_AUTH_TEST_INBOX) ||
        ENV_DEFAULTS.MOCK_AUTH_TEST_INBOX) !== 'true'
    ) {
      throw new NotFoundException()
    }
    const token = email ? readPasswordResetMail(email) : undefined
    if (!token) {
      throw new NotFoundException('No password reset mail to this address')
    }
    res.setHeader('Cache-Control', 'no-store')
    return { token }
  }
}

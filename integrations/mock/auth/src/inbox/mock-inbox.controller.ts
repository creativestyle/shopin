import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Query,
} from '@nestjs/common'
import { readPasswordResetMail } from './password-reset-inbox'

/** The mails the mock would send, for tests; served only with mock auth and MOCK_AUTH_TEST_INBOX=true. */
@Controller('mock-auth/inbox')
export class MockInboxController {
  @Get('password-reset')
  @Header('Cache-Control', 'no-store')
  passwordReset(@Query('email') email?: string): { token: string } {
    const token = email ? readPasswordResetMail(email) : undefined
    if (!token) {
      throw new NotFoundException('No password reset mail to this address')
    }
    return { token }
  }
}

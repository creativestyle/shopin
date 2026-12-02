import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import type { LoginRequest, TokenFields } from '@core/contracts/auth/login'
import type { SignInResult } from '@core/contracts/auth/identity'
import {
  MockSessionService,
  endSession,
  openSession,
  findCustomerByEmail,
  signedIn,
  verifyPassword,
} from '@integrations/mock-core'

@Injectable()
export class MockLoginService {
  constructor(private readonly sessionService: MockSessionService) {}

  async login(loginRequest: LoginRequest): Promise<SignInResult & TokenFields> {
    const customer = findCustomerByEmail(loginRequest.email)
    if (
      !customer ||
      !(await verifyPassword(customer.passwordHash, loginRequest.password))
    ) {
      throw new UnauthorizedException('Invalid email or password')
    }
    if (!customer.isEmailVerified) {
      throw new ForbiddenException(
        'Please verify your email address before logging in'
      )
    }

    // A fresh session: the guest's tokens must not become customer credentials
    const { tokens } = openSession(customer.id)
    const guestSessionId = await this.sessionService.getSessionId()
    if (guestSessionId) {
      signedIn(guestSessionId, customer.id)
      endSession(guestSessionId)
    }

    return {
      success: true,
      ...tokens,
      identity: {
        provider: 'mock',
        subject: customer.id,
        email: customer.email,
        emailVerified: customer.isEmailVerified,
        firstName: customer.firstName,
        lastName: customer.lastName,
      },
      // the mock's own sign-in: the guest session is taken over (signedIn above)
      handover: { customerId: customer.id },
    }
  }
}

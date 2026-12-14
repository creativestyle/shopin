import { ConflictException, Injectable } from '@nestjs/common'
import { randomUUID } from 'crypto'
import type {
  RegisterRequest,
  RegisterResponse,
} from '@core/contracts/auth/register'
import {
  MockSessionService,
  findCustomerByEmail,
  getSessionCustomerId,
  hashPassword,
  saveCustomer,
  signedUp,
} from '@integrations/mock-core'

@Injectable()
export class MockRegisterService {
  constructor(private readonly sessionService: MockSessionService) {}

  async register(registerRequest: RegisterRequest): Promise<RegisterResponse> {
    const passwordHash = await hashPassword(registerRequest.password)
    // No await between the check and the save, so two sign-ups cannot both pass it
    if (findCustomerByEmail(registerRequest.email)) {
      throw new ConflictException('Email is already in use')
    }
    const id = `mock-customer-${randomUUID()}`
    saveCustomer({
      id,
      email: registerRequest.email.trim(),
      firstName: registerRequest.firstName,
      lastName: registerRequest.lastName,
      salutation: registerRequest.salutation || undefined,
      dateOfBirth: registerRequest.dateOfBirth || undefined,
      version: 1,
      passwordHash,
      isEmailVerified: false,
      addresses: [],
    })
    // The account gets a copy of the guest's carts, for its first sign-in on any device; the guest keeps theirs
    const guestSessionId = await this.sessionService.getSessionId()
    if (guestSessionId && !getSessionCustomerId(guestSessionId)) {
      signedUp(guestSessionId, id)
    }
    return { success: true }
  }
}

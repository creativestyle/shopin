import { ConflictException, Injectable } from '@nestjs/common'
import { randomUUID } from 'crypto'
import type {
  RegisterRequest,
  RegisterResult,
} from '@core/contracts/auth/register'
import {
  MockSessionService,
  findCustomerByEmail,
  getSessionCustomerId,
  hashPassword,
  saveCustomer,
  endSession,
  signedIn,
} from '@integrations/mock-core'

@Injectable()
export class MockRegisterService {
  constructor(private readonly sessionService: MockSessionService) {}

  async register(registerRequest: RegisterRequest): Promise<RegisterResult> {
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
    // As commercetools' sign-up with the guest's token: what the guest owns becomes the account's, for its first
    // sign-in on any device, and the guest session ends
    const guestSessionId = await this.sessionService.getSessionId()
    if (guestSessionId && !getSessionCustomerId(guestSessionId)) {
      signedIn(guestSessionId, id)
      endSession(guestSessionId)
      return { success: true, guestTakenOver: true }
    }
    return { success: true }
  }
}

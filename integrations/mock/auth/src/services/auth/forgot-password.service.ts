import { Injectable } from '@nestjs/common'
import type {
  ForgotPasswordRequest,
  ForgotPasswordResponse,
} from '@core/contracts/auth/forgot-password'
import {
  findCustomerByEmail,
  issuePasswordToken,
} from '@integrations/mock-core'
import { mailPasswordReset } from '../../inbox/password-reset-inbox'

@Injectable()
export class MockForgotPasswordService {
  async forgotPassword(
    request: ForgotPasswordRequest
  ): Promise<ForgotPasswordResponse> {
    const customer = findCustomerByEmail(request.email)
    if (!customer) {
      return { success: false }
    }
    const passwordResetToken = issuePasswordToken(customer.id)
    mailPasswordReset(customer.email, passwordResetToken)
    return { success: true, passwordResetToken }
  }
}

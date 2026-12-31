import { Injectable, Scope } from '@nestjs/common'
import type {
  ChangeCustomerEmailRequest,
  ChangeCustomerPasswordRequest,
  CustomerResponse,
  UpdateCustomerRequest,
} from '@core/contracts/customer/customer'
import { UserClientService } from '../client/user-client.service'
import { ServerClientService } from '@integrations/commercetools-core'
import { MyCustomerApiResponseSchema } from '../schemas/customer'
import { mapUpdateCustomerRequestToActions } from '../helpers/customer-update-actions'
import { mapCustomerToResponse } from '../mappers/customer'
import { isDuplicateEmailError } from '@integrations/commercetools-core'
import { isInvalidCredentialsError } from '../helpers/is-invalid-credentials-error'
import { hasStatusCode } from '../helpers/has-status-code'
import { InvalidCurrentPasswordException } from '../exceptions/invalid-current-password.exception'
import { EmailInUseException } from '../exceptions/email-in-use.exception'
import { EmailUnchangedException } from '../exceptions/email-unchanged.exception'

/**
 * commercetools puts a password token's value into the CustomerPasswordTokenCreated message when the token lives 60
 * minutes or less; this one is for the shop's own use, at once, so no mailer may see it.
 */
const OWN_PASSWORD_TOKEN_TTL_MINUTES = 61

/** The error without the request it carries, whose body holds a password or a token. */
function withoutRequest(error: unknown): unknown {
  for (const e of [error, (error as { error?: unknown } | null)?.error]) {
    if (typeof e === 'object' && e !== null) {
      delete (e as { originalRequest?: unknown }).originalRequest
    }
  }
  return error
}

@Injectable({ scope: Scope.REQUEST })
export class CommercetoolsCustomerService {
  constructor(
    private readonly userClientService: UserClientService,
    private readonly serverClientService: ServerClientService
  ) {}

  async getCurrentCustomer(): Promise<CustomerResponse & { version: number }> {
    const client = await this.userClientService.getClient()
    const response = await client.me().get().execute()
    const customer = MyCustomerApiResponseSchema.parse(response.body)

    return mapCustomerToResponse(customer)
  }

  async updateCustomer(
    updateCustomerRequest: UpdateCustomerRequest
  ): Promise<CustomerResponse> {
    const client = await this.userClientService.getClient()
    const currentCustomer = await this.getCurrentCustomer()
    const actions = mapUpdateCustomerRequestToActions(updateCustomerRequest)

    if (actions.length === 0) {
      return currentCustomer
    }

    const response = await client
      .me()
      .post({
        body: {
          actions,
          version: currentCustomer.version,
        },
      })
      .execute()

    const updatedCustomer = MyCustomerApiResponseSchema.parse(response.body)

    return mapCustomerToResponse(updatedCustomer)
  }

  /**
   * Changes the sign-in email after checking the current password.
   * Commercetools resets isEmailVerified on every changeEmail, so an unchanged
   * email (ignoring case) is rejected instead of sent.
   */
  async changeCustomerEmail(
    changeCustomerEmailRequest: ChangeCustomerEmailRequest
  ): Promise<CustomerResponse> {
    const { email, currentPassword } = changeCustomerEmailRequest
    const currentCustomer = await this.getCurrentCustomer()

    await this.verifyPassword(currentCustomer.email, currentPassword)

    if (email.toLowerCase() === currentCustomer.email.toLowerCase()) {
      throw new EmailUnchangedException()
    }

    try {
      return await this.postEmailChange(email, currentCustomer.version).catch(
        async (error: unknown) => {
          if (
            !hasStatusCode(error) ||
            error.statusCode !== 409 ||
            isDuplicateEmailError(error)
          ) {
            throw error
          }
          // Customer changed since its version was read; retry once with a fresh one
          const { version } = await this.getCurrentCustomer()
          return this.postEmailChange(email, version)
        }
      )
    } catch (error: unknown) {
      if (isDuplicateEmailError(error)) {
        throw new EmailInUseException()
      }
      throw error
    }
  }

  private async postEmailChange(
    email: string,
    version: number
  ): Promise<CustomerResponse> {
    const client = await this.userClientService.getClient()
    const response = await client
      .me()
      .post({
        body: {
          actions: [{ action: 'changeEmail', email }],
          version,
        },
      })
      .execute()

    return mapCustomerToResponse(
      MyCustomerApiResponseSchema.parse(response.body)
    )
  }

  /**
   * Checks the current password, then sets the new one through the reset flow: commercetools documents only for a
   * reset that it ends every access and refresh token of the customer. A step that is refused leaves the old password;
   * a reset whose answer is lost may have set the new one.
   */
  async changeCustomerPassword({
    currentPassword,
    newPassword,
  }: ChangeCustomerPasswordRequest): Promise<void> {
    const { email } = await this.getCurrentCustomer()
    await this.verifyPassword(email, currentPassword)

    const customers = this.serverClientService.getClient().customers()
    try {
      const { body: token } = await customers
        .passwordToken()
        .post({ body: { email, ttlMinutes: OWN_PASSWORD_TOKEN_TTL_MINUTES } })
        .execute()
      await customers
        .passwordReset()
        .post({ body: { tokenValue: token.value, newPassword } })
        .execute()
    } catch (error: unknown) {
      throw withoutRequest(error)
    }
  }

  private async verifyPassword(email: string, password: string): Promise<void> {
    try {
      await this.serverClientService
        .getClient()
        .login()
        .post({ body: { email, password } })
        .execute()
    } catch (error: unknown) {
      if (isInvalidCredentialsError(error)) {
        throw new InvalidCurrentPasswordException()
      }
      throw withoutRequest(error)
    }
  }
}

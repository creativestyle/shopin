import { Injectable, UnauthorizedException } from '@nestjs/common'
import type {
  ChangeCustomerEmailRequest,
  ChangeCustomerEmailResponse,
  CustomerResponse,
  UpdateCustomerRequest,
} from '@core/contracts/customer/customer'
import type {
  AddAddressRequest,
  UpdateAddressRequest,
  AddressResponse,
  AddressesResponse,
} from '@core/contracts/customer/address'
import type { ChangeEmailService } from '@core/contracts/core/data-source-interfaces'
import { Ports, Services } from '../../data-source/ports.module'
import { isOwnSignIn } from '../../data-source/providers'
import { SessionService } from '../../common/session/session.service'

@Injectable()
export class CustomerService {
  constructor(
    private readonly services: Services,
    private readonly session: SessionService,
    private readonly ports: Ports
  ) {}

  async getCurrentCustomer(): Promise<CustomerResponse> {
    const { customerService } = this.services
    return customerService.getCurrentCustomer()
  }

  async updateCustomer(
    updateCustomerRequest: UpdateCustomerRequest
  ): Promise<CustomerResponse> {
    const { customerService } = this.services
    return customerService.updateCustomer(updateCustomerRequest)
  }

  /**
   * Password and sign-in e-mail belong to the identity provider: an outside sign-in that offers the flow changes
   * them there; the commerce platform's own sign-in (and any sign-in without the flow) through the customer API.
   */
  private outsideFlow<K extends 'changePasswordService' | 'changeEmailService'>(
    name: K
  ) {
    return isOwnSignIn() ? undefined : this.ports.auth?.accountFlows?.[name]
  }

  private async signedInSubject(): Promise<string> {
    const identity = await this.session.identity()
    if (!identity) {
      throw new UnauthorizedException('Not signed in')
    }
    return identity.subject
  }

  async changeCustomerPassword(changeCustomerPasswordRequest: {
    currentPassword: string
    newPassword: string
  }): Promise<void> {
    const flow = this.outsideFlow('changePasswordService')
    if (flow) {
      await flow.changePassword(
        await this.signedInSubject(),
        changeCustomerPasswordRequest
      )
    } else {
      await this.services.customerService.changeCustomerPassword(
        changeCustomerPasswordRequest
      )
    }
    // every other session of this shopper stops working (server-side); this one is re-issued
    await this.session.revokeOtherSessions()
  }

  async changeCustomerEmail(
    changeCustomerEmailRequest: ChangeCustomerEmailRequest
  ): Promise<ChangeCustomerEmailResponse> {
    const { customerService } = this.services
    const flow = this.outsideFlow('changeEmailService')
    const customer = flow
      ? await this.changeEmailAtIdentityProvider(
          flow,
          changeCustomerEmailRequest
        )
      : await customerService.changeCustomerEmail(changeCustomerEmailRequest)

    if (customer.isEmailVerified !== false) {
      return { customer }
    }

    // TODO: temporary solution to return email token to frontend, it should send email.
    // The token comes from the identity provider's account flows; without one the change stands without a token.
    const generateEmailTokenService =
      this.ports.auth?.accountFlows?.generateEmailTokenService
    if (!generateEmailTokenService) {
      return { customer }
    }
    const { emailToken } = await generateEmailTokenService.generateEmailToken({
      email: customer.email,
    })

    return { customer, emailToken }
  }

  /** The identity provider moves the sign-in e-mail (unverified until confirmed); the linked customer follows it. */
  private async changeEmailAtIdentityProvider(
    flow: ChangeEmailService,
    request: ChangeCustomerEmailRequest
  ): Promise<CustomerResponse> {
    await flow.changeEmail(await this.signedInSubject(), request)
    const customerId = await this.session.linkedCustomer()
    if (customerId) {
      await this.ports.commerce.customers?.setEmail(customerId, request.email)
    }
    const customer = await this.services.customerService.getCurrentCustomer()
    return { ...customer, isEmailVerified: false }
  }

  async getAddresses(): Promise<AddressesResponse> {
    const { customerAddressService } = this.services
    return customerAddressService.getAddresses()
  }

  async addAddress(
    addAddressRequest: AddAddressRequest
  ): Promise<AddressResponse> {
    const { customerAddressService } = this.services
    return customerAddressService.addAddress(addAddressRequest)
  }

  async updateAddress(
    updateAddressRequest: UpdateAddressRequest
  ): Promise<AddressResponse> {
    const { customerAddressService } = this.services
    return customerAddressService.updateAddress(updateAddressRequest)
  }

  async deleteAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.services
    return customerAddressService.deleteAddress(addressId)
  }

  async setDefaultShippingAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.services
    return customerAddressService.setDefaultShippingAddress(addressId)
  }

  async setDefaultBillingAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.services
    return customerAddressService.setDefaultBillingAddress(addressId)
  }
}

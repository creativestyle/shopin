import { Injectable } from '@nestjs/common'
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
import type { LogoutRequest } from '@core/contracts/auth/logout'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { TokenStorageService } from '../../common/token-management/token-storage.service'

@Injectable()
export class CustomerService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly tokenStorageService: TokenStorageService
  ) {}

  async getCurrentCustomer(): Promise<CustomerResponse> {
    const { customerService } = this.dataSourceFactory.getServices()
    return customerService.getCurrentCustomer()
  }

  async updateCustomer(
    updateCustomerRequest: UpdateCustomerRequest
  ): Promise<CustomerResponse> {
    const { customerService } = this.dataSourceFactory.getServices()
    return customerService.updateCustomer(updateCustomerRequest)
  }

  async changeCustomerPassword(changeCustomerPasswordRequest: {
    currentPassword: string
    newPassword: string
  }): Promise<void> {
    const { customerService } = this.dataSourceFactory.getServices()
    return customerService.changeCustomerPassword(changeCustomerPasswordRequest)
  }

  /**
   * Revokes the session's tokens at the auth integration, as sign-out does, and ends every session of a customer an
   * outside sign-in linked (a platform's own sign-in ended them with the change). Both run, whichever fails.
   */
  async revokeSession(tokens: LogoutRequest): Promise<void> {
    const signIn = await this.tokenStorageService.getSignIn()
    const steps = [
      () =>
        this.dataSourceFactory.getAuthServices().logoutService.logout(tokens),
    ]
    if (signIn && !this.dataSourceFactory.isPlatformSignIn()) {
      steps.push(() =>
        this.dataSourceFactory
          .getServices()
          .customerLinkService.endSessions(signIn.customerId)
      )
    }
    const results = await Promise.allSettled(steps.map(async (step) => step()))
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) {
      throw failed.reason
    }
  }

  async changeCustomerEmail(
    changeCustomerEmailRequest: ChangeCustomerEmailRequest
  ): Promise<ChangeCustomerEmailResponse> {
    const { customerService } = this.dataSourceFactory.getServices()
    const customer = await customerService.changeCustomerEmail(
      changeCustomerEmailRequest
    )

    if (customer.isEmailVerified !== false) {
      return { customer }
    }

    // TODO: temporary solution to return email token to frontend, it should send email.
    const { generateEmailTokenService } =
      this.dataSourceFactory.getAuthServices()
    const { emailToken } = await generateEmailTokenService.generateEmailToken({
      email: customer.email,
    })

    return { customer, emailToken }
  }

  async getAddresses(): Promise<AddressesResponse> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.getAddresses()
  }

  async addAddress(
    addAddressRequest: AddAddressRequest
  ): Promise<AddressResponse> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.addAddress(addAddressRequest)
  }

  async updateAddress(
    updateAddressRequest: UpdateAddressRequest
  ): Promise<AddressResponse> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.updateAddress(updateAddressRequest)
  }

  async deleteAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.deleteAddress(addressId)
  }

  async setDefaultShippingAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.setDefaultShippingAddress(addressId)
  }

  async setDefaultBillingAddress(addressId: string): Promise<void> {
    const { customerAddressService } = this.dataSourceFactory.getServices()
    return customerAddressService.setDefaultBillingAddress(addressId)
  }
}

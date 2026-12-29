import { BadRequestException, Injectable } from '@nestjs/common'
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
import { isUnverifiedStandIn } from '@core/contracts/auth/identity'
import { DataSourceFactory } from '../../data-source/data-source.factory'

/** A stand-in address stays inside the BFF: the customer has no address the shop may use. */
const shown = (customer: CustomerResponse): CustomerResponse =>
  isUnverifiedStandIn(customer.email) ? { ...customer, email: '' } : customer

@Injectable()
export class CustomerService {
  constructor(private readonly dataSourceFactory: DataSourceFactory) {}

  async getCurrentCustomer(): Promise<CustomerResponse> {
    const { customerService } = this.dataSourceFactory.getServices()
    return shown(await customerService.getCurrentCustomer())
  }

  async updateCustomer(
    updateCustomerRequest: UpdateCustomerRequest
  ): Promise<CustomerResponse> {
    const { customerService } = this.dataSourceFactory.getServices()
    return shown(await customerService.updateCustomer(updateCustomerRequest))
  }

  async changeCustomerPassword(changeCustomerPasswordRequest: {
    currentPassword: string
    newPassword: string
  }): Promise<void> {
    const { customerService } = this.dataSourceFactory.getServices()
    return customerService.changeCustomerPassword(changeCustomerPasswordRequest)
  }

  /** Revokes the session's tokens at the auth integration, as sign-out does. */
  async revokeSession(tokens: LogoutRequest): Promise<void> {
    const { logoutService } = this.dataSourceFactory.getAuthServices()
    await logoutService.logout(tokens)
  }

  async changeCustomerEmail(
    changeCustomerEmailRequest: ChangeCustomerEmailRequest
  ): Promise<ChangeCustomerEmailResponse> {
    // Stand-in addresses belong to social sign-ins: taking one would block that sign-in's account
    if (isUnverifiedStandIn(changeCustomerEmailRequest.email)) {
      throw new BadRequestException('This email address cannot be used')
    }
    const { customerService } = this.dataSourceFactory.getServices()
    const customer = await customerService.changeCustomerEmail(
      changeCustomerEmailRequest
    )

    if (customer.isEmailVerified !== false) {
      return { customer: shown(customer) }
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

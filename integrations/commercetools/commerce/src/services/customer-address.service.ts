import { Injectable, NotFoundException, Scope } from '@nestjs/common'
import {
  type AddAddressRequest,
  type UpdateAddressRequest,
  type AddressResponse,
  type AddressesResponse,
  AddressResponseSchema,
} from '@core/contracts/customer/address'
import { UserClientService } from '../client/user-client.service'
import { MyCustomerApiResponseSchema } from '../schemas/customer'
import {
  MyCustomerAddressApiResponse,
  MyCustomerWithAddressesResponseSchema,
} from '../schemas/customer-address'
import { MyCustomerUpdateAction } from '@commercetools/platform-sdk'
import { isConcurrentModificationError } from '@integrations/commercetools-core'

// Another update of the customer (a second click, another tab) can take the version first
const MAX_UPDATE_ATTEMPTS = 3

/** Actions that do the same when sent twice; adding or changing an address is not resent. */
const REPEATABLE_ACTIONS = new Set<MyCustomerUpdateAction['action']>([
  'addShippingAddressId',
  'addBillingAddressId',
  'setDefaultShippingAddress',
  'setDefaultBillingAddress',
  'removeAddress',
])

@Injectable({ scope: Scope.REQUEST })
export class CommercetoolsCustomerAddressService {
  constructor(private readonly userClientService: UserClientService) {}

  async getAddresses(): Promise<AddressesResponse> {
    const customer = await this.getCustomerWithAddresses()

    return {
      addresses: customer.addresses || [],
      defaultShippingAddressId: customer.defaultShippingAddressId,
      defaultBillingAddressId: customer.defaultBillingAddressId,
      shippingAddressIds: customer.shippingAddressIds,
      billingAddressIds: customer.billingAddressIds,
    }
  }

  async addAddress(
    addAddressRequest: AddAddressRequest
  ): Promise<AddressResponse> {
    const { isDefaultShipping, isDefaultBilling, ...addressData } =
      addAddressRequest

    const updatedCustomer = MyCustomerWithAddressesResponseSchema.parse(
      await this.updateCustomer([
        {
          action: 'addAddress',
          address: addressData,
        },
      ])
    )
    const newAddress =
      updatedCustomer.addresses?.[updatedCustomer.addresses.length - 1]

    if (!newAddress) {
      throw new Error('Failed to add address')
    }

    // Adding addresses to shipping and billing address so they are available for selection
    const actions: MyCustomerUpdateAction[] = [
      {
        action: 'addShippingAddressId',
        addressId: newAddress.id,
      },
      {
        action: 'addBillingAddressId',
        addressId: newAddress.id,
      },
    ]

    this.addDefaultAddressActions(
      actions,
      newAddress.id,
      isDefaultShipping,
      isDefaultBilling
    )

    await this.updateCustomer(actions, updatedCustomer.version)

    return AddressResponseSchema.parse(newAddress)
  }

  async updateAddress(
    updateAddressRequest: UpdateAddressRequest
  ): Promise<AddressResponse> {
    const { id, isDefaultShipping, isDefaultBilling, ...addressData } =
      updateAddressRequest
    const customer = await this.getCustomerWithAddresses()
    if (!customer.addresses?.some((address) => address.id === id)) {
      throw new NotFoundException(`Address not found: ${id}`)
    }

    const actions: MyCustomerUpdateAction[] = [
      {
        action: 'changeAddress',
        addressId: id,
        address: addressData,
      },
    ]

    this.addDefaultAddressActions(
      actions,
      id,
      isDefaultShipping,
      isDefaultBilling
    )

    const updatedCustomer = MyCustomerWithAddressesResponseSchema.parse(
      await this.updateCustomer(actions, customer.version)
    )
    const updatedAddress = updatedCustomer.addresses?.find(
      (addr: MyCustomerAddressApiResponse) => addr.id === id
    )

    if (!updatedAddress) {
      throw new Error('Address not found after update')
    }

    return AddressResponseSchema.parse(updatedAddress)
  }

  async deleteAddress(addressId: string): Promise<void> {
    await this.updateCustomer([
      {
        action: 'removeAddress',
        addressId,
      },
    ])
  }

  async setDefaultShippingAddress(addressId: string): Promise<void> {
    await this.updateCustomer([
      {
        action: 'setDefaultShippingAddress',
        addressId,
      },
    ])
  }

  async setDefaultBillingAddress(addressId: string): Promise<void> {
    await this.updateCustomer([
      {
        action: 'setDefaultBillingAddress',
        addressId,
      },
    ])
  }

  private async getCustomerWithAddresses() {
    const client = await this.userClientService.getClient()
    const response = await client.me().get().execute()
    return MyCustomerWithAddressesResponseSchema.parse(response.body)
  }

  private async getCurrentCustomer() {
    const client = await this.userClientService.getClient()
    const response = await client.me().get().execute()
    const customer = MyCustomerApiResponseSchema.parse(response.body)
    return { client, customer }
  }

  /**
   * Sends `actions` with the customer's current version (`version`, when the caller just got it). When all of them
   * are repeatable, resends them with the customer read again while commercetools refuses a version another update
   * took first.
   */
  private async updateCustomer(
    actions: MyCustomerUpdateAction[],
    version?: number
  ): Promise<unknown> {
    const client = await this.userClientService.getClient()
    const attempts = actions.every(({ action }) =>
      REPEATABLE_ACTIONS.has(action)
    )
      ? MAX_UPDATE_ATTEMPTS
      : 1
    for (let attempt = 1; ; attempt++) {
      const currentVersion =
        attempt === 1 && version !== undefined
          ? version
          : (await this.getCurrentCustomer()).customer.version
      try {
        const response = await client
          .me()
          .post({ body: { version: currentVersion, actions } })
          .execute()
        return response.body
      } catch (error) {
        if (attempt >= attempts || !isConcurrentModificationError(error)) {
          throw error
        }
      }
    }
  }

  private addDefaultAddressActions(
    actions: MyCustomerUpdateAction[],
    addressId: string,
    isDefaultShipping?: boolean,
    isDefaultBilling?: boolean
  ): void {
    if (isDefaultShipping === true) {
      actions.push({
        action: 'setDefaultShippingAddress',
        addressId,
      })
    }
    if (isDefaultBilling === true) {
      actions.push({
        action: 'setDefaultBillingAddress',
        addressId,
      })
    }
  }
}

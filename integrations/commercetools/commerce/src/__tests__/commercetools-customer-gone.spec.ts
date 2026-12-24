import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsCustomerService } from '../services/customer.service'
import { CommercetoolsCustomerAddressService } from '../services/customer-address.service'

const CUSTOMER = {
  id: 'ct-customer',
  version: 3,
  email: 'ada@example.com',
  addresses: [],
}
const customerType = { typeId: 'type', id: 'customer-type' }
const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}

/** What the commercetools client throws for a customer id it does not have, e.g. one the back office deleted. */
const notFound = (code: string) =>
  Object.assign(new Error(`404 ${code}`), {
    statusCode: 404,
    body: { statusCode: 404, errors: [{ code }] },
  })

/** The customer and address services, reading `me()`, which answers `body` or fails with `error`. */
function services({ body, error }: { body?: unknown; error?: unknown }) {
  const client = {
    me: () => ({
      get: () => ({
        execute: () =>
          error ? Promise.reject(error) : Promise.resolve({ body }),
      }),
    }),
  }
  const users = { getClient: async () => client }
  return {
    customers: new CommercetoolsCustomerService(users as never, {} as never),
    addresses: new CommercetoolsCustomerAddressService(users as never),
  }
}

describe('a customer commercetools no longer has, or the back office blocked', () => {
  for (const [how, answer] of [
    ['deleted (not found)', { error: notFound('ResourceNotFound') }],
    [
      'blocked (the custom field blocked)',
      {
        body: {
          ...CUSTOMER,
          custom: { type: customerType, fields: { blocked: true } },
        },
      },
    ],
  ] as const) {
    it(`is gone for the profile and the address book, reads and writes, when ${how}`, async () => {
      const { customers, addresses } = services(answer)

      for (const call of [
        () => customers.getCurrentCustomer(),
        () => addresses.getAddresses(),
        // a write reads the customer's version first: a blocked customer's write would succeed on commercetools
        () => addresses.addAddress(ADDRESS),
        () => addresses.deleteAddress('address-1'),
      ]) {
        await assert.rejects(call(), { name: 'CustomerGoneError' })
      }
    })
  }

  it('reads a customer who is not blocked', async () => {
    const { customers, addresses } = services({
      body: {
        ...CUSTOMER,
        custom: { type: customerType, fields: { blocked: false } },
      },
    })

    assert.equal((await customers.getCurrentCustomer()).id, 'ct-customer')
    assert.deepEqual((await addresses.getAddresses()).addresses, [])
  })

  it('leaves any other 404 as it is: a wrong project key answers General', async () => {
    const general = notFound('General')
    const { customers } = services({ error: general })

    await assert.rejects(customers.getCurrentCustomer(), (error) => {
      assert.equal(error, general)
      return true
    })
  })
})

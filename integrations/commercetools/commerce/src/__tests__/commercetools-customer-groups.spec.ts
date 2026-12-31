import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsCustomerService } from '../services/customer.service'
import { ownerScopedClient } from '../client/owner-scoped-client'

const CUSTOMER = { id: 'c1', email: 'ada@example.com', version: 1 }
const group = (id: string) => ({ typeId: 'customer-group', id })

/** The two ways to the platform's customer: the shopper's own token, or the project API for a sign-in elsewhere. */
const CLIENTS = {
  "the shopper's token": (get: () => unknown) => ({ me: () => ({ get }) }),
  'a sign-in elsewhere': (get: () => unknown) =>
    ownerScopedClient(
      {
        carts: () => ({}),
        orders: () => ({}),
        payments: () => ({}),
        shoppingLists: () => ({}),
        customers: () => ({ withId: () => ({ get }) }),
      } as never,
      { customerId: CUSTOMER.id }
    ),
}

for (const [way, client] of Object.entries(CLIENTS)) {
  const groupsOf = async (fields: object) => {
    const get = () => ({
      execute: async () => ({ body: { ...CUSTOMER, ...fields } }),
    })
    const service = new CommercetoolsCustomerService(
      { getClient: async () => client(get) } as never,
      {} as never
    )
    return (await service.getCurrentCustomer()).customerGroupIds
  }

  describe(`commercetools customer groups with ${way}`, () => {
    it('reads the group of every assignment', async () => {
      const customerGroupAssignments = [
        { customerGroup: group('members') },
        { customerGroup: group('staff') },
      ]

      assert.deepEqual(await groupsOf({ customerGroupAssignments }), [
        'members',
        'staff',
      ])
    })

    it('has none for a customer without assignments, the legacy single group included', async () => {
      assert.deepEqual(await groupsOf({}), [])
      assert.deepEqual(await groupsOf({ customerGroup: group('legacy') }), [])
    })
  })
}

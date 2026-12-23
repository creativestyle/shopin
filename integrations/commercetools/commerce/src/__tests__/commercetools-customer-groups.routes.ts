// Customer groups through the built BFF's routes, commerce and sign-in served from commercetools by a local fake
// project. Run with `npm run test:routes`, as commercetools-assortment.routes.ts.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  endShop,
  shopper,
  SIGN_IN_SKIP,
  startShop,
  type Shop,
} from './support/routes-shop'

const MEMBER = {
  id: 'customer-1',
  email: 'member@example.com',
  groups: ['group-members', 'group-staff'],
}

describe(
  'customer groups through the BFF routes',
  { skip: SIGN_IN_SKIP ?? false },
  () => {
    let shop: Shop
    before(async () => {
      shop = await startShop([], [MEMBER])
    })
    after(() => endShop(shop))

    const signedInMember = async () => {
      const member = shopper(shop, 'en-US')
      const { status } = await member.post('/auth/login', {
        email: MEMBER.email,
        password: 'Secret123!',
      })
      assert.equal(status, 200)
      return member
    }

    /** The customer whose token created each cart since `from`, undefined for none */
    const cartCustomers = (from: number) =>
      shop.fake.requests
        .slice(from)
        .filter(
          (r) => r.method === 'POST' && /^\/(me\/)?carts(\?|$)/.test(r.path)
        )
        .map((r) => r.customerId)

    it("names a signed-in member's groups", async () => {
      const response = await (await signedInMember()).get('/customer/me')

      const { id, customerGroupIds } = (await response.json()) as Record<
        string,
        unknown
      >
      assert.equal(id, MEMBER.id)
      assert.deepEqual(customerGroupIds, MEMBER.groups)
    })

    it('answers a guest with a cart 200 and an empty body', async () => {
      const guest = shopper(shop, 'en-US')
      assert.equal((await guest.addToCart('prod-1')).status, 201)

      const response = await guest.get('/customer/me')

      assert.equal(response.status, 200)
      assert.equal(await response.text(), '')
    })

    it("creates a member's cart for that customer, and a guest's for none", async () => {
      const member = await signedInMember()
      const from = shop.fake.requests.length

      assert.equal((await member.addToCart('prod-1')).status, 201)
      assert.equal(
        (await shopper(shop, 'en-US').addToCart('prod-1')).status,
        201
      )

      assert.deepEqual(cartCustomers(from), [MEMBER.id, undefined])
    })
  }
)

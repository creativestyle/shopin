// Customer groups through the built BFF's routes, commerce and sign-in served from commercetools by a local fake
// project. Run with `npm run test:routes`, as commercetools-assortment.routes.ts.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { CartResponse } from '@core/contracts/cart/cart'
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
const OTHER_CUSTOMER = {
  id: 'customer-2',
  email: 'other@example.com',
  groups: ['group-staff'],
}
const DISCOUNT = {
  id: 'discount-1',
  name: { 'en-US': 'Members save 5' },
  centAmount: 500,
  group: 'group-members',
}

describe(
  'customer groups through the BFF routes',
  { skip: SIGN_IN_SKIP ?? false },
  () => {
    let shop: Shop
    before(async () => {
      shop = await startShop([], [MEMBER, OTHER_CUSTOMER], DISCOUNT)
    })
    after(() => endShop(shop))

    const signedIn = async ({ email }: typeof MEMBER) => {
      const customer = shopper(shop, 'en-US')
      const { status } = await customer.post('/auth/login', {
        email,
        password: 'Secret123!',
      })
      assert.equal(status, 200)
      return customer
    }

    /** The customer whose token created each cart since `from`, undefined for none */
    const cartCustomers = (from: number) =>
      shop.fake.requests
        .slice(from)
        .filter((r) => r.method === 'POST' && /\/carts(\?|$)/.test(r.path))
        .map((r) => r.customerId)

    it("names a signed-in member's groups", async () => {
      const response = await (await signedIn(MEMBER)).get('/customer/me')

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
      const member = await signedIn(MEMBER)
      const from = shop.fake.requests.length

      assert.equal((await member.addToCart('prod-1')).status, 201)
      assert.equal(
        (await shopper(shop, 'en-US').addToCart('prod-1')).status,
        201
      )

      assert.deepEqual(cartCustomers(from), [MEMBER.id, undefined])
    })

    it("shows the group's cart discount on a member's cart, not on a guest's or another customer's", async () => {
      /** Name and cents of each discount on the cart the shopper reads after adding a product */
      const discounts = async (customer: ReturnType<typeof shopper>) => {
        assert.equal((await customer.addToCart('prod-1')).status, 201)
        const response = await customer.get('/cart')
        const cart = (await response.json()) as CartResponse
        assert.ok(cart.id)
        return cart.discounts?.map((d) => ({
          name: d.name,
          cents: d.amount.regularPriceInCents,
        }))
      }

      assert.deepEqual(await discounts(await signedIn(MEMBER)), [
        { name: 'Members save 5', cents: 500 },
      ])
      assert.equal(await discounts(shopper(shop, 'en-US')), undefined)
      assert.equal(await discounts(await signedIn(OTHER_CUSTOMER)), undefined)
    })
  }
)

import { it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestException } from '@nestjs/common'
import { CartService } from '..'
import { WishlistService } from '../services/wishlist.service'
import { fakeStores } from './fake-stores'
import { tailoringApi } from './fake-tailoring'

const answer = (body: object) => ({ execute: async () => ({ body }) })
const totalPrice = { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 }
const held = { id: 'held-1', version: 1, lineItems: [], totalPrice }
type Write = { body: { actions: { variantId?: number }[] } }
const post = mock.fn<(request: Write) => object>(() => answer(held))
const lists = () => ({ withId: () => ({ get: () => answer(held), post }) })
const me = () => ({ carts: lists, shoppingLists: lists })
const client = { me, inStoreKeyWithStoreKeyValue: (): unknown => client }
const user = { getClient: async () => client } as never
const server = {
  productProjections: () => ({
    get: () => answer({ results: [] }),
    withId: () => ({ get: () => answer({ masterVariant: { id: 1 } }) }),
  }),
  ...tailoringApi().api,
} as never
const language = { getCurrentLanguage: () => 'en-US' } as never
const catalog = { getClient: () => server } as never
const cart = new CartService(user, catalog, language, fakeStores())
const wishlist = new WishlistService(user, language, fakeStores(), server)

const productId = 'shirt'
const writes: Record<string, (variantId?: string) => Promise<unknown>> = {
  addToWishlist: (variantId) =>
    wishlist.addToWishlist('held-1', { productId, variantId }),
  addToCart: (variantId) => cart.addToCart('held-1', productId, variantId),
  addLineItems: (variantId) =>
    cart.addLineItems('held-1', [{ productId, variantId, quantity: 1 }]),
}

for (const [name, add] of Object.entries(writes)) {
  it(`${name} sends a whole variant id or none, and refuses the rest`, async () => {
    post.mock.resetCalls()
    for (const id of ['12abc', 'abc', '0', '1.5', ' 12', '1234567890']) {
      await assert.rejects(add(id), BadRequestException, id)
    }
    assert.equal(post.mock.callCount(), 0)
    for (const id of ['12', '999999999', '', undefined]) {
      await add(id)
    }
    assert.deepEqual(
      post.mock.calls.map((c) => c.arguments[0].body.actions[0]?.variantId),
      [12, 999999999, undefined, undefined]
    )
  })
}

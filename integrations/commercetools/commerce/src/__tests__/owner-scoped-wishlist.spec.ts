import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fakeStores } from './fake-stores'
import { tailoringApi } from './fake-tailoring'
import { UserClientService } from '../client/user-client.service'
import { WishlistService } from '../services/wishlist.service'

const GUEST = { anonymousId: 'guest-1' }

/** The project API with shopping lists, in memory. */
function fakeProject() {
  const lists: Record<string, unknown>[] = []
  const run = (body: unknown) => ({ execute: async () => ({ body }) })
  const list = (ID: string) => lists.find((l) => l.id === ID)
  return {
    // built up front by the owner-scoped client; this test does not reach them
    carts: () => ({}),
    orders: () => ({}),
    shoppingLists: () => ({
      get: () => run({ results: lists }),
      post: ({ body }: { body: Record<string, unknown> }) => {
        const created = { ...body, id: 'list-1', version: 1, lineItems: [] }
        lists.push(created)
        return run(created)
      },
      withId: ({ ID }: { ID: string }) => ({
        get: () => run(list(ID)),
        post: ({
          body,
        }: {
          body: { actions: { productId: string; variantId?: number }[] }
        }) => {
          const current = list(ID)! as {
            version: number
            lineItems: unknown[]
          }
          for (const { productId, variantId } of body.actions) {
            current.lineItems.push({
              id: `item-${productId}`,
              productId,
              name: { 'en-US': 'Shirt' },
              variant: { id: variantId ?? 1, images: [] },
            })
          }
          current.version += 1
          return run(current)
        },
      }),
    }),
  }
}

/** The server client's product reads: no products, no tailoring */
const productClient = {
  productProjections: () => ({
    get: () => ({ execute: async () => ({ body: { results: [] } }) }),
  }),
  ...tailoringApi().api,
}

// commercetools commerce with no sign-in configured: every shopper is a guest, served through the project API
describe('commercetools wishlist for a guest of a shop without sign-in', () => {
  it('adds a product and reads the wishlist back', async () => {
    const project = fakeProject()
    const userClient = new UserClientService(
      {} as never,
      { getAccessToken: async () => undefined } as never,
      { getClient: () => project } as never,
      { getOwner: async () => GUEST }
    )
    const wishlists = new WishlistService(
      userClient,
      { getCurrentLanguage: () => 'en-US' },
      fakeStores(),
      productClient as never
    )

    const { id } = await wishlists.getOrCreateWishlist()
    await wishlists.addToWishlist(id, { productId: 'shirt', variantId: '1' })

    const wishlist = await wishlists.getWishlist(id)
    assert.deepEqual(
      wishlist.items.map((item) => item.product.id),
      ['shirt']
    )
  })
})

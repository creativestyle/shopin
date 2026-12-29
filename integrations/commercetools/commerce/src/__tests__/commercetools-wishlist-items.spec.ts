import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fakeStores } from './fake-stores'
import { tailoringApi } from './fake-tailoring'
import { UserClientService } from '../client/user-client.service'
import { WishlistService } from '../services/wishlist.service'

const GUEST = { anonymousId: 'guest-1' }
const LIST_ID = 'list-1'
const ITEMS = ['p1', 'p2', 'p3', 'p4', 'p5'].map((productId, i) => ({
  productId,
  variantId: i === 0 ? '2' : undefined,
}))

type Update = { body: { version: number; actions: Record<string, unknown>[] } }

/** The wishlist service of an outside sign-in's guest, over the project API with one list at version 7 of `owner` */
function createService(owner = GUEST) {
  const calls: ('read' | 'update')[] = []
  const updates: Update['body'][] = []
  const list = {
    id: LIST_ID,
    version: 7,
    ...owner,
    lineItems: [] as unknown[],
  }
  const project = {
    // built up front by the owner-scoped client; these tests do not reach them
    carts: () => ({}),
    orders: () => ({}),
    shoppingLists: () => ({
      withId: () => ({
        get: () => ({
          execute: async () => {
            calls.push('read')
            return { body: list }
          },
        }),
        post: ({ body }: Update) => ({
          execute: async () => {
            calls.push('update')
            updates.push(body)
            if (body.version !== list.version) {
              throw Object.assign(new Error('conflict'), { statusCode: 409 })
            }
            list.lineItems.push(
              ...body.actions.map(({ productId, variantId }) => ({
                id: `item-${productId}`,
                productId,
                name: { 'en-US': 'Shirt' },
                variant: { id: variantId ?? 1, images: [] },
              }))
            )
            return { body: list }
          },
        }),
      }),
    }),
  }
  const service = new WishlistService(
    new UserClientService(
      {} as never,
      { getAccessToken: async () => undefined } as never,
      { getClient: () => project } as never,
      { getOwner: async () => GUEST }
    ),
    { getCurrentLanguage: () => 'en-US' },
    fakeStores(),
    {
      productProjections: () => ({
        get: () => ({ execute: async () => ({ body: { results: [] } }) }),
      }),
      ...tailoringApi().api,
    } as never
  )
  return { service, calls, updates }
}

describe('CommercetoolsWishlistService.addItemsToWishlist', () => {
  it('sends five items as one update at the version given, with no read but the owner check', async () => {
    const { service, calls, updates } = createService()

    const { items } = await service.addItemsToWishlist(LIST_ID, ITEMS, {
      expectedVersion: 7,
    })

    assert.deepEqual(calls, ['read', 'update'])
    assert.equal(updates[0]?.version, 7)
    assert.deepEqual(
      updates[0]?.actions,
      ITEMS.map(({ productId }, i) => ({
        action: 'addLineItem',
        productId,
        variantId: i === 0 ? 2 : undefined,
        quantity: 1,
      }))
    )
    assert.deepEqual(
      items.map((item) => item.product.id),
      ['p1', 'p2', 'p3', 'p4', 'p5']
    )
  })

  it('is refused when the list moved past the version given, without another try', async () => {
    const { service, updates } = createService()

    await assert.rejects(
      service.addItemsToWishlist(LIST_ID, ITEMS, { expectedVersion: 6 }),
      { statusCode: 409 }
    )

    assert.equal(updates.length, 1)
  })

  it('reads the list for its version when none is given', async () => {
    const { service, updates } = createService()

    await service.addItemsToWishlist(LIST_ID, ITEMS)

    assert.equal(updates[0]?.version, 7)
  })

  it('sends no update for a list of another owner', async () => {
    const { service, updates } = createService({ anonymousId: 'guest-2' })

    await assert.rejects(
      service.addItemsToWishlist(LIST_ID, ITEMS, { expectedVersion: 7 }),
      { statusCode: 404 }
    )

    assert.deepEqual(updates, [])
  })
})

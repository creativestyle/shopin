import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { fakeStores } from './fake-stores'
import { CartService } from '..'
import {
  CartInventoryMode,
  resolveInventoryMode,
} from '../config/inventory-mode'
import { descriptor } from '../descriptor'

/** A CartService whose shopper creates carts; the options, if given, as the shop config has them. */
function createService(options?: Record<string, unknown>) {
  const posts = mock.fn<
    (request: { body: Record<string, unknown> }) => {
      execute: () => Promise<{ body: object }>
    }
  >(() => ({
    execute: async () => ({
      body: {
        id: 'cart-1',
        version: 1,
        lineItems: [],
        totalPrice: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
      },
    }),
  }))
  const shopper = { me: () => ({ carts: () => ({ post: posts }) }) }
  Object.assign(shopper, { inStoreKeyWithStoreKeyValue: () => shopper })
  const service = new CartService(
    { getClient: async () => shopper } as never,
    { getClient: () => ({}) } as never,
    { getCurrentLanguage: () => 'de-DE' } as never,
    fakeStores(),
    undefined,
    options && new CartInventoryMode(options)
  )
  const sentMode = () => posts.mock.calls[0]?.arguments[0].body.inventoryMode
  return { service, sentMode }
}

describe('commercetools inventoryMode option', () => {
  it('is ReserveOnOrder when the shop config names none, and the named mode otherwise', () => {
    assert.equal(resolveInventoryMode(undefined), 'ReserveOnOrder')
    assert.equal(descriptor.options.inventoryMode?.default, 'ReserveOnOrder')
    assert.equal(resolveInventoryMode('TrackOnly'), 'TrackOnly')
    assert.equal(resolveInventoryMode('None'), 'None')
  })

  it('stops the BFF at start on a mode commercetools does not have', () => {
    assert.throws(
      () => resolveInventoryMode('reserveOnOrder'),
      /must be 'ReserveOnOrder', 'TrackOnly' or 'None'/
    )
  })
})

describe('commercetools CartService creating a cart', () => {
  it('creates the cart in ReserveOnOrder when the options name no mode', async () => {
    const { service, sentMode } = createService({})

    await service.createCart()

    assert.equal(sentMode(), 'ReserveOnOrder')
  })

  it('creates the cart in ReserveOnOrder when the mode is not injected', async () => {
    const { service, sentMode } = createService()

    await service.createCart()

    assert.equal(sentMode(), 'ReserveOnOrder')
  })

  it('creates the cart in the mode the options name', async () => {
    const { service, sentMode } = createService({ inventoryMode: 'TrackOnly' })

    await service.createCart()

    assert.equal(sentMode(), 'TrackOnly')
  })
})

describe('commercetools CartService reading the active cart', () => {
  const none = async () => ({ body: { results: [] } })
  const down = () => Promise.reject(new Error('down'))
  for (const { when, execute, marks } of [
    { when: 'the call fails', execute: down, marks: 1 },
    { when: 'the customer has none', execute: none, marks: 0 },
  ]) {
    it(`is null when ${when}, marked ${marks} time(s)`, async () => {
      const degraded = mock.fn()
      Object.assign(globalThis, {
        [Symbol.for('shopin.markDegraded')]: degraded,
      })
      const me = () => ({ carts: () => ({ get: () => ({ execute }) }) })
      const shopper = { inStoreKeyWithStoreKeyValue: () => ({ me }) }
      const service = new CartService(
        { getClient: async () => shopper } as never,
        {} as never,
        { getCurrentLanguage: () => 'de-DE' } as never,
        fakeStores()
      )

      assert.equal(await service.getActiveCart(), null)
      assert.equal(degraded.mock.callCount(), marks)
    })
  }
})

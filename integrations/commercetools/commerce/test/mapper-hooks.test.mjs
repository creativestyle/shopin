/**
 * The shop's mapper hooks (`commercetools({ mappers })`, docs/extending.md): each runs after the built-in
 * mapper and gets the commercetools resource, so a custom field reaches the contract.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import cartService from '../dist/services/cart.service.js'
import commercePart from '../dist/parts/commerce.js'
import shopin from '../dist/shopin.js'
import mapperHooks from '../dist/mapper-hooks.js'

const { CartService } = cartService
const commerce = commercePart.default
const { commercetools } = shopin
const { MapperHooks: MapperHooksToken } = mapperHooks

/** The store has no distribution channel (StoreChannels): prices by currency and country. */
const noChannel = { priceChannel: () => undefined }

const cartBody = {
  id: 'cart-1',
  version: 1,
  lineItems: [],
  totalPrice: { centAmount: 0, currencyCode: 'EUR' },
  custom: {
    type: { typeId: 'type', id: 't1' },
    fields: { giftMessage: 'Happy birthday' },
  },
}

const processCart = (hooks) => {
  const service = new CartService(
    {},
    {},
    { getCurrentLanguage: () => 'en-US' },
    noChannel,
    hooks
  )
  return service.processCartResponse(cartBody, 'en-US')
}

describe('commercetools mapper hooks', () => {
  it('the cart hook reads the cart custom field after the built-in mapper', async () => {
    const cart = await processCart({
      cart: (raw, mapped) => ({
        ...mapped,
        giftMessage: raw.custom?.fields?.giftMessage,
      }),
    })
    assert.equal(cart.id, 'cart-1')
    assert.equal(cart.giftMessage, 'Happy birthday')
  })

  it('the cart a discount code returns also goes through the cart hook', async () => {
    const service = new CartService(
      {},
      {},
      { getCurrentLanguage: () => 'en-US' },
      noChannel,
      {
        cart: (raw, mapped) => ({
          ...mapped,
          giftMessage: raw.custom?.fields?.giftMessage,
        }),
      }
    )
    // the cart commercetools answers the update with: the code applies
    service.updateCartWithActionsRaw = async () => ({
      ...cartBody,
      discountCodes: [
        {
          discountCode: {
            typeId: 'discount-code',
            id: 'dc-1',
            obj: { code: 'SAVE10' },
          },
          state: 'MatchesCart',
        },
      ],
    })
    const cart = await service.addDiscountCode('cart-1', 'SAVE10')
    assert.equal(cart.id, 'cart-1')
    assert.equal(cart.giftMessage, 'Happy birthday')
  })

  it('without a hook the cart has no shop field', async () => {
    const cart = await processCart()
    assert.equal('giftMessage' in cart, false)
  })

  it('the descriptor hands the hooks to the commerce port', () => {
    const cart = (_, mapped) => mapped
    const integration = commercetools({ mappers: { cart } })
    for (const load of [integration.ports.commerce]) {
      const hooks = load().providers.find((p) => p.provide === MapperHooksToken)
      assert.deepEqual(hooks?.useValue, { cart })
    }
    assert.equal(commerce.category, 'commerce')
  })
})

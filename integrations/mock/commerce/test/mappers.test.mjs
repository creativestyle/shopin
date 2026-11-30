/**
 * The shop's mapper hooks (`mock({ mappers })`, docs/extending.md): each runs after the built-in mapping, gets
 * the mock platform's record (cart custom fields) and the mapped contract. Without a hook the services are passed
 * through untouched.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import descriptor from '../dist/shopin.js'
import { cartFields } from '../dist/services/cart.service.js'

const cart = (id) => ({ id, version: 1, lineItems: [], itemCount: 0 })
const facade = () => ({
  cartService: {
    getCart: async (id) => cart(id),
    getShippingMethods: async () => ({ shippingMethods: [] }),
  },
  cartPaymentService: { setPaymentMethod: async (id) => cart(id) },
  customers: { marker: true },
})
const shop = descriptor.mock({
  mappers: {
    cart: (raw, mapped) => ({
      ...mapped,
      giftMessage: raw.custom.fields.giftMessage,
    }),
  },
})

test('the cart hook adds the shop field from the cart custom fields, on every service that returns a cart', async () => {
  cartFields.set('c1', { giftMessage: 'Happy birthday' })
  const commerce = shop.ports.commerce().useFactory(facade())
  assert.equal(
    (await commerce.cartService.getCart('c1')).giftMessage,
    'Happy birthday'
  )
  assert.equal(
    (await commerce.cartPaymentService.setPaymentMethod('c1')).giftMessage,
    'Happy birthday'
  )
  // a result that is no cart passes through
  assert.deepEqual(await commerce.cartService.getShippingMethods(), {
    shippingMethods: [],
  })
  // the other members are kept (the BFF copies the port's own keys)
  assert.deepEqual(commerce.customers, { marker: true })
})

test('without hooks the services are the originals and carry no shop field', async () => {
  cartFields.set('c2', { giftMessage: 'not mapped' })
  const services = facade()
  const commerce = descriptor.mock().ports.commerce().useFactory(services)
  assert.equal(commerce.cartService, services.cartService)
  assert.equal(
    (await commerce.cartService.getCart('c2')).giftMessage,
    undefined
  )
})

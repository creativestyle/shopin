// Each language's store keeps its own carts, as commercetools' Stores do.
import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import {
  copyGuestCartsToCustomer,
  moveGuestCartsToCustomer,
} from '../services/cart.service'
import { CartService } from '../services'
import { customerOwner, guestOwner } from '@integrations/mock-core'
import { enUsMockApi } from './create-cart-service'

let ids = 0

/** A guest and the customer they become: their cart services, each in the language asked for. */
function shopper() {
  const guestId = `store-guest-${++ids}`
  const customerId = `store-customer-${ids}`
  const as = (language: string, signedIn: boolean) =>
    new CartService(
      { getCurrentLanguage: () => language } as never,
      { setContext: mock.fn(), warn: mock.fn() } as never,
      {
        getOwner: async () =>
          signedIn ? customerOwner(customerId) : guestOwner(guestId),
        getCustomerId: async () => (signedIn ? customerId : undefined),
      } as never,
      enUsMockApi
    )
  return {
    guest: (language: string) => as(language, false),
    customer: (language: string) => as(language, true),
    signIn: () => moveGuestCartsToCustomer(guestId, customerId),
    signUp: () => copyGuestCartsToCustomer(guestId, customerId),
  }
}

/** A cart in the service's store holding `products` */
async function cartOf(service: CartService, ...products: string[]) {
  const { id } = await service.createCart()
  for (const product of products) {
    await service.addToCart(id, product)
  }
  return id
}

const activeCart = async (service: CartService) => {
  const cart = await service.getActiveCart()
  return cart && [cart.id, cart.lineItems.map((line) => line.productId)]
}

describe('mock carts belong to the store of the language', () => {
  it('a cart of another store is not found, read or changed, and stays as it was', async () => {
    const { guest } = shopper()
    const id = await cartOf(guest('en-US'), 'p-1')

    await assert.rejects(guest('de-DE').getCart(id), NotFoundException)
    await assert.rejects(guest('de-DE').addToCart(id, 'p-2'), NotFoundException)

    assert.equal((await guest('en-US').getCart(id)).lineItems.length, 1)
  })

  it('two stores sharing a currency keep their carts apart', async () => {
    const { guest, customer, signIn } = shopper()
    // Both in USD: a language the shop does not list has the default one's currency
    const us = await cartOf(guest('en-US'), 'p-1')
    const gb = await cartOf(guest('en-GB'), 'p-2')
    signIn()

    assert.deepEqual(await activeCart(customer('en-US')), [us, ['p-1']])
    assert.deepEqual(await activeCart(customer('en-GB')), [gb, ['p-2']])
  })

  it("at sign-in a guest cart joins the customer's cart of the same store only", async () => {
    const { guest, customer, signIn } = shopper()
    const us = await cartOf(customer('en-US'), 'p-1')
    const eu = await cartOf(customer('de-DE'), 'p-2')
    await cartOf(guest('en-US'), 'p-3')
    signIn()

    assert.deepEqual(await activeCart(customer('en-US')), [us, ['p-1', 'p-3']])
    assert.deepEqual(await activeCart(customer('de-DE')), [eu, ['p-2']])
  })

  it("at sign-up the account's copy is of the guest cart's store", async () => {
    const { guest, customer, signUp } = shopper()
    await cartOf(guest('de-DE'), 'p-1')
    signUp()

    assert.deepEqual((await activeCart(customer('de-DE')))?.[1], ['p-1'])
    assert.equal(await activeCart(customer('en-US')), null)
  })
})

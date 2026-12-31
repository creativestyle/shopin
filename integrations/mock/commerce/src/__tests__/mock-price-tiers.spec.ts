import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import type { CartResponse } from '@core/contracts/cart/cart'
import { TIERED_PRICES } from '../generators'
import { ProductService } from '../services'
import {
  cartOwnerStore,
  cartStore,
  moveGuestCartsToCustomer,
} from '../services/cart.service'
import { customerOwner, guestOwner } from '@integrations/mock-core'
import { createCartService, enUsMockApi } from './create-cart-service'

const products = new ProductService(enUsMockApi, {
  getCurrentLanguage: () => 'en-US',
} as never)
const page = async (slug: string) => (await products.getProduct(slug)).product
const idOf = async (slug: string) => (await page(slug)).id

/** Each line's quantity and unit price, and the subtotal */
const priced = (cart: CartResponse) => ({
  lines: cart.lineItems.map((l) => [l.quantity, l.price.regularPriceInCents]),
  subtotal: cart.subtotal.regularPriceInCents,
})

describe('mock product page', () => {
  it('lists the tiers by ascending minimum quantity', async () => {
    assert.deepEqual((await page(TIERED_PRICES.product)).price, {
      regularPriceInCents: 2000,
      currency: 'USD',
      fractionDigits: 2,
      tiers: [
        { minimumQuantity: 5, unitPriceInCents: 1800 },
        { minimumQuantity: 10, unitPriceInCents: 1650 },
      ],
    })
  })

  it('lists none on a product with a discount', async () => {
    assert.deepEqual((await page(TIERED_PRICES.onSale)).price, {
      regularPriceInCents: 2000,
      discountedPriceInCents: 1600,
      currency: 'USD',
      fractionDigits: 2,
    })
  })
})

describe('mock cart line of a tiered product', () => {
  it('follows its quantity up over both tiers and back down', async () => {
    const service = createCartService()
    const tiered = await idOf(TIERED_PRICES.product)
    const { id } = await service.createCart()
    let cart = await service.addToCart(id, tiered, undefined, 4)
    const line = cart.lineItems[0]!.id

    assert.deepEqual(priced(cart), { lines: [[4, 2000]], subtotal: 8000 })
    for (const [quantity, unit] of [
      [5, 1800],
      [9, 1800],
      [10, 1650],
      [9, 1800],
      [4, 2000],
      [12, 1650],
      [1, 2000],
    ] as const) {
      cart = await service.updateCartItem(id, line, quantity)
      assert.deepEqual(priced(cart), {
        lines: [[quantity, unit]],
        subtotal: quantity * unit,
      })
      assert.equal(cart.itemCount, quantity)
      assert.equal(cart.grandTotal.regularPriceInCents, quantity * unit)
    }
  })

  it('is at the tier when added at its minimum, and leaves the other lines as they are when removed', async () => {
    const service = createCartService()
    const tiered = await idOf(TIERED_PRICES.product)
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1', undefined, 10)
    const cart = await service.addToCart(id, tiered, undefined, 5)

    assert.deepEqual(priced(cart), {
      lines: [
        [10, 1000],
        [5, 1800],
      ],
      subtotal: 19000,
    })
    assert.deepEqual(
      priced(await service.removeCartItem(id, cart.lineItems[1]!.id)),
      { lines: [[10, 1000]], subtotal: 10000 }
    )
  })

  it('is priced alone: two lines below the minimum stay at the base price', async () => {
    const service = createCartService()
    const tiered = await idOf(TIERED_PRICES.product)
    const { id } = await service.createCart()
    await service.addToCart(id, tiered, '1', 3)
    const cart = await service.addToCart(id, tiered, '2', 3)

    assert.deepEqual(priced(cart), {
      lines: [
        [3, 2000],
        [3, 2000],
      ],
      subtotal: 12000,
    })
  })

  it('costs the discounted price at every quantity of a product on sale', async () => {
    const service = createCartService()
    const onSale = await idOf(TIERED_PRICES.onSale)
    const { id } = await service.createCart()
    const cart = await service.addToCart(id, onSale, undefined, 4)
    assert.deepEqual(priced(cart), { lines: [[4, 1600]], subtotal: 6400 })

    assert.deepEqual(
      priced(await service.updateCartItem(id, cart.lineItems[0]!.id, 10)),
      { lines: [[10, 1600]], subtotal: 16000 }
    )
  })

  it('takes the tier of the quantity a sign-in merge raises it to', async () => {
    const service = createCartService()
    const tiered = await idOf(TIERED_PRICES.product)
    const [guest, customer] = [randomUUID(), randomUUID()]
    const theirs = await service.createCart()
    await service.addToCart(theirs.id, tiered, '1', 2)
    const guests = await service.createCart()
    await service.addToCart(guests.id, tiered, '1', 5)
    await service.addToCart(guests.id, tiered, '2', 10)
    cartOwnerStore.set(theirs.id, customerOwner(customer))
    cartOwnerStore.set(guests.id, guestOwner(guest))

    moveGuestCartsToCustomer(guest, customer)

    const merged = cartStore.get(theirs.id)!
    assert.deepEqual(priced(merged), {
      lines: [
        [5, 1800],
        [10, 1650],
      ],
      subtotal: 25500,
    })
    assert.equal(merged.itemCount, 15)
  })
})

// Quantity price tiers through the built BFF on the mock (TIERED_PRICES in shopin-currency-prices.ts): the product route
// lists them and the cart route prices a line at the tier its quantity reaches.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp(['commerce'])

const TIERED = 'e2e-tiered-price'
const ON_SALE = 'e2e-tiered-price-on-sale'

const productPage = async (shopper, slug) =>
  (await shopper.send('get', `/bff/product/slug/${slug}/page`)).body.product

test(
  'the product route lists the tiers of the price, ascending, in the store currency',
  CASES,
  async () => {
    for (const [language, currency] of [
      ['en-US', 'USD'],
      ['de-DE', 'EUR'],
    ]) {
      const shopper = browser(server, new Map(), {
        'Accept-Language': language,
      })
      const { price } = await productPage(shopper, TIERED)
      assert.equal(price.currency, currency)
      assert.deepEqual(price.tiers, [
        { minimumQuantity: 5, unitPriceInCents: 1800 },
        { minimumQuantity: 10, unitPriceInCents: 1650 },
      ])
    }
  }
)

test(
  'the product route lists no tiers under a product discount',
  CASES,
  async () => {
    const { price } = await productPage(browser(server), ON_SALE)
    assert.equal(price.discountedPriceInCents, 1600)
    assert.equal(price.tiers, undefined)
  }
)

test(
  'the cart route switches a line to the tier price at its minimum, and back below it',
  CASES,
  async () => {
    const shopper = browser(server)
    const { id: productId } = await productPage(shopper, TIERED)
    const cart = async () => {
      const { lineItems, subtotal } = (await shopper.send('get', '/bff/cart'))
        .body
      return [
        lineItems[0].price.regularPriceInCents,
        subtotal.regularPriceInCents,
      ]
    }
    const added = await shopper.send('post', '/bff/cart/items', {
      productId,
      quantity: 4,
    })
    assert.equal(added.status, 201)
    assert.deepEqual(await cart(), [2000, 8000])
    const lineItemId = (await shopper.send('get', '/bff/cart')).body
      .lineItems[0].id

    for (const [quantity, unitPrice] of [
      [5, 1800],
      [10, 1650],
      [4, 2000],
    ]) {
      const changed = await shopper.send('put', '/bff/cart/items', {
        lineItemId,
        quantity,
      })
      assert.equal(changed.status, 200)
      assert.deepEqual(await cart(), [unitPrice, unitPrice * quantity])
    }
  }
)

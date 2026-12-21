// Stock on the built BFF and mock commerce: the product route has each variant's stock, and the cart takes no more of
// a variant than its stock, refusing with the quantity there is and leaving the cart as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

// The mock commerce's fixtures (STOCK_PRODUCTS): 2 of the default variant and every other sold out; all sold out
const PARTLY_SOLD_OUT = 'e2e-partly-sold-out'
const SOLD_OUT = 'e2e-sold-out'

const productPage = async (shopper, slug) =>
  (await shopper.send('get', `/bff/product/slug/${slug}/page`)).body.product

const quantityInCart = async (shopper, productId, variantId) =>
  ((await shopper.send('get', '/bff/cart')).body?.lineItems ?? [])
    .filter((l) => l.productId === productId && l.variantId === variantId)
    .reduce((sum, l) => sum + l.quantity, 0)

test('the product route has each variant’s stock', CASES, async () => {
  const shopper = browser(server)

  const partly = await productPage(shopper, PARTLY_SOLD_OUT)
  const [first, ...rest] = partly.variants
  assert.equal(first.id, partly.variantId)
  assert.equal(first.availableQuantity, 2)
  assert.ok(rest.length > 0 && rest.every((v) => v.availableQuantity === 0))

  const soldOut = await productPage(shopper, SOLD_OUT)
  assert.ok(soldOut.variants.every((v) => v.availableQuantity === 0))
})

test(
  'adding more than the stock is refused with 400 naming the quantity there is',
  CASES,
  async () => {
    const shopper = browser(server)
    const { id: productId, variantId } = await productPage(
      shopper,
      PARTLY_SOLD_OUT
    )
    const add = (quantity) =>
      shopper.send('post', '/bff/cart/items', {
        productId,
        variantId,
        quantity,
      })

    assert.equal((await add(1)).status, 201)
    const refused = await add(2)

    assert.equal(refused.status, 400)
    assert.equal(refused.body.reason, 'insufficientStock')
    assert.equal(refused.body.details.availableQuantity, 2)
    assert.equal(await quantityInCart(shopper, productId, variantId), 1)
    assert.equal((await add(1)).status, 201)
    assert.equal(await quantityInCart(shopper, productId, variantId), 2)
  }
)

test('a sold-out variant is refused with none available', CASES, async () => {
  const shopper = browser(server)
  const { id: productId, variantId } = await productPage(shopper, SOLD_OUT)

  const refused = await shopper.send('post', '/bff/cart/items', {
    productId,
    variantId,
    quantity: 1,
  })

  assert.equal(refused.status, 400)
  assert.deepEqual(
    {
      reason: refused.body.reason,
      available: refused.body.details.availableQuantity,
    },
    { reason: 'insufficientStock', available: 0 }
  )
})

test('a product that tracks no stock takes any quantity', CASES, async () => {
  const shopper = browser(server)

  const added = await shopper.send('post', '/bff/cart/items', {
    productId: 'p-1',
    quantity: 50,
  })

  assert.equal(added.status, 201)
  assert.equal(added.body.reason, undefined)
})

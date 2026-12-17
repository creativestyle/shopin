// One cart to several addresses on the built BFF and mock commerce: each address takes its own delivery method and
// its shipping counts in the totals, and payment does not start while a quantity has no address.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp()

const address = (city) => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city,
  country: 'DE',
  email: 'ada@example.com',
})

/** A shopper with one line of 3 items at 10.00 each, paying by invoice. */
async function shopperWithThree() {
  const shopper = browser(server)
  const added = await shopper.send('post', '/bff/cart/items', {
    productId: 'p-1',
    quantity: 3,
  })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  return { shopper, line: added.body.lineItems[0].id }
}

const split = (line, first, second) => ({
  shipping: [
    {
      key: 'home',
      address: address('Berlin'),
      lines: [{ lineItemId: line, quantity: first }],
    },
    {
      key: 'gift',
      address: address('Hamburg'),
      lines: [{ lineItemId: line, quantity: second }],
    },
  ],
})

test(
  'one line goes 2 to one address and 1 to another, each with its own delivery method in the totals',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()

    const splitCart = await shopper.send(
      'put',
      '/bff/cart/shipping-split',
      split(line, 2, 1)
    )
    assert.equal(splitCart.status, 200, JSON.stringify(splitCart.body))
    assert.deepEqual(
      splitCart.body.shippingSplit.map(({ key, lines }) => [key, lines]),
      [
        ['home', [{ lineItemId: line, quantity: 2 }]],
        ['gift', [{ lineItemId: line, quantity: 1 }]],
      ]
    )

    const methods = await shopper.send(
      'get',
      '/bff/cart/shipping-methods?splitKey=gift'
    )
    assert.ok(
      methods.body.shippingMethods.some(({ id }) => id === 'express'),
      JSON.stringify(methods.body)
    )
    await shopper.send('put', '/bff/cart/shipping-split/method', {
      key: 'home',
      shippingMethodId: 'express',
    })
    const cart = await shopper.send('put', '/bff/cart/shipping-split/method', {
      key: 'gift',
      shippingMethodId: 'express',
    })

    assert.equal(cart.status, 200, JSON.stringify(cart.body))
    // 3 x 10.00 plus 3.00 express to each address
    assert.equal(cart.body.grandTotal.regularPriceInCents, 3000 + 300 + 300)
    assert.deepEqual(
      cart.body.shippingSplit.map(
        ({ shippingInfo }) => shippingInfo.shippingMethodId
      ),
      ['express', 'express']
    )
  }
)

test(
  'payment does not start while a quantity has no address, and the refusal names the line',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()
    await shopper.send('put', '/bff/cart/shipping-split', split(line, 1, 1))
    for (const key of ['home', 'gift']) {
      await shopper.send('put', '/bff/cart/shipping-split/method', {
        key,
        shippingMethodId: 'standard',
      })
    }

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'unassignedQuantity')
    assert.deepEqual(response.body.details, { lineItemIds: [line] })
  }
)

test(
  'payment does not start while an address has no delivery method',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()
    await shopper.send('put', '/bff/cart/shipping-split', split(line, 2, 1))
    await shopper.send('put', '/bff/cart/shipping-split/method', {
      key: 'home',
      shippingMethodId: 'standard',
    })

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'missingShippingMethod')
    assert.deepEqual(response.body.details, { keys: ['gift'] })
  }
)

test(
  'payment does not start while an address receives no items, after its line was lowered',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()
    await shopper.send('put', '/bff/cart/shipping-split', split(line, 2, 1))
    for (const key of ['home', 'gift']) {
      await shopper.send('put', '/bff/cart/shipping-split/method', {
        key,
        shippingMethodId: 'express',
      })
    }
    // 2 left: both go to home, gift keeps nothing
    await shopper.send('put', '/bff/cart/items', {
      lineItemId: line,
      quantity: 2,
    })

    const response = await shopper.send('post', '/bff/payment/initiate')

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'emptyAddress')
    assert.deepEqual(response.body.details, { keys: ['gift'] })
  }
)

test(
  'a split naming more of a line than the cart holds is refused',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()

    const response = await shopper.send(
      'put',
      '/bff/cart/shipping-split',
      split(line, 2, 2)
    )

    assert.equal(response.status, 400)
    assert.equal(response.body.reason, 'overAssigned')
  }
)

test(
  'removing the split ships the cart to one address again',
  CASES,
  async () => {
    const { shopper, line } = await shopperWithThree()
    await shopper.send('put', '/bff/cart/shipping-split', split(line, 2, 1))
    await shopper.send('put', '/bff/cart/shipping-split/method', {
      key: 'home',
      shippingMethodId: 'express',
    })

    const response = await shopper.send('delete', '/bff/cart/shipping-split')

    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal(response.body.shippingSplit, undefined)
    assert.equal(response.body.grandTotal.regularPriceInCents, 3000)
  }
)

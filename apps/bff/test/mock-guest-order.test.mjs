// A guest order on the built BFF, mock commerce and mock psp: from the search to the order, no request leaves this
// machine, so none reaches a vendor.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

// Every host outside this machine a connection was opened to. `fetch`, `node:http` and `node:https` all open theirs
// here; refused before DNS, and recorded because the BFF may catch the error.
// Limits: a request through a proxy on this machine or from a child process is not seen.
const outside = []
const LOCAL = ['localhost', '127.0.0.1', '::1']
const { connect } = net.Socket.prototype
net.Socket.prototype.connect = function (...args) {
  // node's own clients pass their arguments as one normalized array
  const [target, second] = Array.isArray(args[0]) ? args[0] : args
  const { path, host = 'localhost' } =
    typeof target === 'object'
      ? target
      : { host: typeof second === 'string' ? second : undefined }
  if (!path && !LOCAL.includes(host)) {
    outside.push(host)
    throw new Error(`Request to an outside host: ${host}`)
  }
  return connect.apply(this, args)
}

// Imports the built app, so the guard above also sees requests at start
const { cases: CASES, server } = await nestApp()
after(() => {
  net.Socket.prototype.connect = connect
})

const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'ada@example.com',
}

// Without CASES: the guard needs no mock, so this runs on every shop
test('the guard refuses and records fetch, node:http and node:https', async () => {
  const get = (client, url) =>
    new Promise((resolve, reject) => {
      client.get(url, resolve).on('error', reject)
    })
  const calls = {
    'fetch.invalid': () => fetch('https://fetch.invalid'),
    'http.invalid': () => get(http, 'http://http.invalid'),
    'https.invalid': () => get(https, 'https://https.invalid'),
  }
  // Hosts recorded while the app started stay for the case below
  const atStart = outside.length
  try {
    for (const [host, call] of Object.entries(calls)) {
      // The guard's own message, as DNS fails on `.invalid` too; `fetch` carries it in `cause`
      await assert.rejects(call, (error) => {
        const { message } = error.cause ?? error
        assert.equal(message, `Request to an outside host: ${host}`)
        return true
      })
    }
    assert.deepEqual(outside.slice(atStart), Object.keys(calls))
  } finally {
    outside.length = atStart
  }
})

test(
  'a guest searches, adds a found product, pays and gets an order, with no request to an outside host',
  CASES,
  async () => {
    const guest = browser(server)
    /** The body of a request that succeeded; an outside host is named first, as it may be why the request failed. */
    const ok = async (...call) => {
      const { status, body } = await guest.send(...call)
      assert.deepEqual(outside, [], `outside hosts at ${call[1]}`)
      assert.ok(
        status < 300,
        `${call[1]} answered ${status}: ${JSON.stringify(body)}`
      )
      return body
    }

    const { products } = await ok('get', '/bff/productSearch?query=shirt')
    const productId = products[0].id
    await ok('post', '/bff/cart/items', { productId })
    await ok('put', '/bff/cart/shipping-address', ADDRESS)
    await ok('put', '/bff/cart/billing-address', ADDRESS)
    const { shippingMethods } = await ok('get', '/bff/cart/shipping-methods')
    await ok('put', '/bff/cart/shipping-method', {
      shippingMethodId: shippingMethods[0].id,
    })
    await ok('put', '/bff/payment/method', {
      paymentMethodId: 'invoice',
      provider: 'mocked',
      paymentMethodName: 'Invoice',
    })
    const { paymentLink } = await ok('post', '/bff/payment/initiate')
    const { orderId } = await ok('post', '/bff/payment/return', {
      paymentId: paymentLink.split('/').pop(),
      params: { result: 'paid' },
    })
    assert.ok(orderId, 'the paid payment created an order')

    const { lineItems } = await ok('get', `/bff/order/${orderId}`)
    assert.deepEqual(
      lineItems.map((item) => item.productId),
      [productId]
    )
  }
)

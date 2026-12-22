// After an order on the built BFF, mock commerce and mock psp, the BFF has the storefront expire the ordered
// products' cached pages: one call to its /api/revalidate/products with the shared secret and each product's slugs per locale.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

// A storefront that records what it is sent
const calls = []
const storefront = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    calls.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
      body: JSON.parse(body || 'null'),
    })
    response.writeHead(204).end()
  })
})
await new Promise((resolve) => storefront.listen(0, '127.0.0.1', resolve))
after(() => storefront.close())

const { cases: CASES, server } = await nestApp()
process.env.FRONTEND_URL = `http://127.0.0.1:${storefront.address().port}`
process.env.STOREFRONT_REVALIDATE_SECRET = 'shared-secret'

/** A cart of one item, paid at the pretend provider with `result`; the cart as it was and the return's answer. */
async function pay(result) {
  const shopper = browser(server)
  await shopper.send('post', '/bff/cart/items', { productId: 'p-1' })
  await shopper.send('put', '/bff/payment/method', {
    paymentMethodId: 'invoice',
    provider: 'mocked',
    paymentMethodName: 'Invoice',
  })
  const cart = (await shopper.send('get', '/bff/cart')).body
  const started = await shopper.send('post', '/bff/payment/initiate')
  assert.equal(started.status, 201, JSON.stringify(started.body))
  const back = await shopper.send('post', '/bff/payment/return', {
    paymentId: started.body.paymentLink.split('/').pop(),
    params: { result },
  })
  return { cart, back: back.body }
}

/** The calls the storefront got once the BFF's background call had time to arrive. */
async function callsAfterwards() {
  for (let waited = 0; waited < 2000 && calls.length === 0; waited += 50) {
    await sleep(50)
  }
  return calls.splice(0)
}

test(
  "an order has the storefront expire its products' pages, once",
  CASES,
  async () => {
    const { cart, back } = await pay('paid')
    assert.equal(back.status, 'paid')

    assert.deepEqual(await callsAfterwards(), [
      {
        method: 'POST',
        url: '/api/revalidate/products',
        authorization: 'Bearer shared-secret',
        // The mock's slugs are the same in every locale: the line has the request language's
        body: {
          products: [
            { slugByLocale: { 'en-US': cart.lineItems[0].productSlug } },
          ],
        },
      },
    ])
  }
)

test('a payment that ends in no order calls nothing', CASES, async () => {
  const { back } = await pay('failed')
  assert.equal(back.status, 'failed')

  assert.deepEqual(await callsAfterwards(), [])
})

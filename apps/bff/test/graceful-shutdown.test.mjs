// A stop signal during a slow request, against the built BFF: the request completes, a new connection is refused,
// and the process ends by itself. No sleeps: each step waits for what proves the one before. Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Agent, request } from 'node:http'
import { text } from 'node:stream/consumers'
import shop from '@config/shop'
import { browser } from './support/browser.mjs'
import { skip, startBff } from './support/start-bff.mjs'

async function answerTo(req) {
  const [response] = await once(req, 'response')
  const { statusCode: status, headers } = response
  return { status, headers, body: await text(response) }
}

/** Resolves once `url` refuses a new connection: the shutdown has begun. The test's time limit ends a wait in vain. */
async function refusal(url) {
  for (;;) {
    try {
      await answerTo(request(url, { agent: false }).end())
    } catch (error) {
      // A connection caught by the close is reset, not refused: try again
      if (error.code === 'ECONNREFUSED') {
        return
      }
    }
  }
}

/** A request the BFF has and whose body it waits for: `end` it with `body` to get the answer. */
async function held(url, body, { headers, ...options } = {}) {
  const req = request(url, {
    ...options,
    headers: {
      ...headers,
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body),
      'expect': '100-continue',
    },
  })
  req.flushHeaders()
  await once(req, 'continue')
  return req
}

test(
  'a stop signal lets the slow request complete and refuses new ones',
  { skip },
  async (t) => {
    const { url, stop, exited } = await startBff()
    t.after(stop)
    // One connection, kept open: what the storefront holds to the BFF
    const agent = new Agent({ keepAlive: true, maxSockets: 1 })
    t.after(() => agent.destroy())

    const token = await answerTo(request(`${url}/csrf/token`, { agent }).end())
    const body = JSON.stringify({ productId: 'p-1' })
    const slow = await held(`${url}/cart/items`, body, {
      agent,
      method: 'POST',
      headers: {
        'x-csrf-token': JSON.parse(token.body).token,
        'cookie': token.headers['set-cookie'].map((c) => c.split(';')[0]),
      },
    })
    assert.ok(
      slow.reusedSocket,
      'a BFF that is not stopping keeps connections open'
    )

    stop()
    await refusal(`${url}/csrf/token`)
    const { status, body: cart } = await answerTo(slow.end(body))
    assert.equal(status, 201, cart)
    assert.equal(JSON.parse(cart).lineItems.length, 1)
    // The client keeps its connection open: the BFF closes it, well before Node's keep-alive timeout of 5 s
    const answered = performance.now()
    assert.deepEqual(await exited, [null, 'SIGTERM'])
    const waited = performance.now() - answered
    assert.ok(waited < 2500, `exited ${waited} ms after its last answer`)
  }
)

test(
  'a large answer is sent whole while another request finishes',
  // Only a signed-in customer's addresses make an answer this large
  { skip: skip || (!shop.config.auth && 'needs a shop with sign-in') },
  async (t) => {
    const { url, stop } = await startBff({ BFF_RATE_LIMIT_ENABLED: 'false' })
    t.after(stop)
    const shopper = browser(() => new URL(url).origin)
    const login = { email: 'ada@example.com', password: 'Secret123!' }
    const name = { firstName: 'Ada', lastName: 'Lovelace' }
    const ada = { ...login, ...name, acceptTerms: true }
    const { body } = await shopper.send('post', '/bff/auth/register', ada)
    const confirm = { tokenValue: body.emailToken }
    await shopper.send('post', '/bff/auth/confirm-email', confirm)
    await shopper.send('post', '/bff/auth/login', login)
    // About 10 MB, more than the socket buffers hold: most of it is unsent until the client reads
    const street = { streetName: 'x'.repeat(95_000), postalCode: '10115' }
    const address = { ...ada, ...street, city: 'Berlin', country: 'DE' }
    for (let i = 0; i < 110; i++) {
      await shopper.send('post', '/bff/customer/me/addresses', address)
    }
    const headers = { cookie: [...shopper.jar].map((pair) => pair.join('=')) }
    // Two requests at once: each has its own connection
    const large = await held(`${url}/customer/me/addresses`, '{}', { headers })
    const small = await held(`${url}/csrf/token`, '{}')

    stop()
    await refusal(`${url}/csrf/token`)
    const [answer] = await once(large.end('{}'), 'response')
    const closed = once(small.socket, 'close')
    await answerTo(small.end('{}'))
    await closed

    assert.equal(JSON.parse(await text(answer)).addresses?.length, 110)
  }
)

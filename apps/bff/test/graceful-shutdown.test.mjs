// A stop signal during a slow request, against the built BFF: the request completes, a new connection is refused,
// and the process ends by itself. No sleeps: each step waits for what proves the one before. Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Agent, request } from 'node:http'
import { text } from 'node:stream/consumers'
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
    const slow = request(`${url}/cart/items`, {
      agent,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
        'x-csrf-token': JSON.parse(token.body).token,
        'cookie': token.headers['set-cookie'].map((c) => c.split(';')[0]),
        'expect': '100-continue',
      },
    })
    const answer = answerTo(slow)
    slow.flushHeaders()
    // The BFF has the request and waits for its body
    await once(slow, 'continue')

    stop()
    await refusal(`${url}/csrf/token`)
    slow.end(body)

    const { status, body: cart } = await answer
    assert.equal(status, 201, cart)
    assert.equal(JSON.parse(cart).lineItems.length, 1)
    // The open connection gets one more answer, and is told to close
    const last = await answerTo(request(`${url}/csrf/token`, { agent }).end())
    assert.equal(last.status, 200)
    assert.equal(last.headers.connection, 'close')
    assert.deepEqual(await exited, [null, 'SIGTERM'])
  }
)

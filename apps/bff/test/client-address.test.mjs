// The address the built BFF counts and logs a request under, behind a stand-in for the hosting router: a proxy that
// connects from 127.0.0.1, the only trusted address. Whoever connects from ::1 comes from outside it.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { installed } from '@config/shop'
import { skip, startBff } from './support/start-bff.mjs'

/** `skip`, or the reason when the config leaves `category` out: its routes are not mounted then. */
const skipWithout = (category) =>
  skip ||
  (!installed.some((i) => i.integration.descriptor.category === category) &&
    `needs the mock's ${category} (not installed)`)

const SECRET = 'internal-secret'
const LIMITS = {
  BFF_RATE_LIMIT_ENABLED: 'true',
  BFF_RATE_LIMIT_TTL: '60000',
  BFF_RATE_LIMIT_LIMIT: '1',
  BFF_RATE_LIMIT_SECURE_TTL: '60000',
  BFF_RATE_LIMIT_SECURE_LIMIT: '1',
  BFF_INTERNAL_SECRET: SECRET,
}

/**
 * Appends the client's address to what the client sent, as Upsun documents its router. All clients of a test connect
 * from this machine, so the test names the address the router sees in `x-stand-in-client`.
 */
async function startRouter(bffUrl) {
  const router = createServer((req, res) => {
    const { 'x-stand-in-client': client, ...headers } = req.headers
    const claimed = headers['x-forwarded-for']
    headers['x-forwarded-for'] = claimed ? `${claimed}, ${client}` : client
    const { port } = new URL(bffUrl)
    const { method, url: path } = req
    req.pipe(
      request({ host: '127.0.0.1', port, method, path, headers }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers)
        answer.pipe(res)
      })
    )
  })
  await new Promise((resolve) => router.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${router.address().port}/bff`,
    close: () => {
      router.closeAllConnections()
      router.close()
    },
  }
}

const claiming = (address) => (address ? { 'x-forwarded-for': address } : {})

/** The status of a read through the router by the shopper at `client`, who claims to be `claimed`. */
const readAs = async (router, client, claimed) => {
  const headers = { 'x-stand-in-client': client, ...claiming(claimed) }
  return (await fetch(`${router.url}/store-config`, { headers })).status
}

/** The status of a read that goes around the router. */
const readFromOutside = async (bff, claimed) => {
  const url = bff.url.replace('127.0.0.1', '[::1]')
  return (await fetch(`${url}/store-config`, { headers: claiming(claimed) }))
    .status
}

/** A sign-in with a wrong password through the router; resolves with the auth log line's fields. */
async function failedSignIn({ bff, router }, client, claimed) {
  const headers = { 'x-stand-in-client': client, ...claiming(claimed) }
  const csrf = await fetch(`${router.url}/csrf/token`, { headers })
  const { token } = await csrf.json()
  const cookie = csrf.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const from = bff.lines.length
  const answer = await fetch(`${router.url}/auth/login`, {
    method: 'POST',
    headers: {
      ...headers,
      cookie,
      'x-csrf-token': token,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email: 'nobody@example.com',
      password: 'Wrong123!',
    }),
  })
  assert.equal(answer.status, 401)
  for (let i = 0; i < 50; i++) {
    const line = bff.lines.slice(from).find((text) => text.includes('"ipHash"'))
    if (line) {
      assert.ok(!line.includes(client), 'the address is logged raw')
      return JSON.parse(line).auth
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.fail('no auth log line')
}

const start = async (env) => {
  const bff = await startBff(env)
  const router = await startRouter(bff.url)
  return {
    bff,
    router,
    stop: () => {
      router.close()
      bff.stop()
    },
  }
}

// One BFF for the limits: each test uses addresses of its own
let limited
before(async () => {
  if (!skip) {
    limited = await start({ ...LIMITS, BFF_TRUSTED_PROXIES: '127.0.0.1' })
  }
})
after(() => limited?.stop())

test(
  'each shopper behind the router has a limit of their own',
  { skip },
  async () => {
    const { router } = limited
    assert.equal(await readAs(router, '203.0.113.1'), 200)
    assert.equal(await readAs(router, '203.0.113.2'), 200)
    assert.equal(await readAs(router, '203.0.113.1'), 429)
    assert.equal(await readAs(router, '203.0.113.2'), 429)
  }
)

test(
  'a shopper who claims other addresses stays in their own limit',
  { skip },
  async () => {
    const { router } = limited
    assert.equal(await readAs(router, '203.0.113.3', '198.51.100.1'), 200)
    assert.equal(await readAs(router, '203.0.113.3', '198.51.100.2'), 429)
    // A claimed trusted address is not skipped over either
    assert.equal(await readAs(router, '203.0.113.3', '127.0.0.1'), 429)
    // and the claimed shopper's limit is untouched
    assert.equal(await readAs(router, '198.51.100.1'), 200)
  }
)

test(
  'a forged header from outside the router changes nothing',
  { skip },
  async () => {
    const { bff, router } = limited
    assert.equal(await readFromOutside(bff, '198.51.100.3'), 200)
    assert.equal(await readFromOutside(bff, '198.51.100.4'), 429)
    assert.equal(await readFromOutside(bff), 429)
    assert.equal(await readAs(router, '198.51.100.3'), 200)
  }
)

test('the IPv6 addresses of one /64 share a limit', { skip }, async () => {
  const { router } = limited
  assert.equal(await readAs(router, '2001:db8:1:2:aaaa::1'), 200)
  assert.equal(await readAs(router, '2001:db8:1:2:bbbb::9'), 429)
  assert.equal(await readAs(router, '2001:db8:1:3::1'), 200)
})

for (const [method, path, category] of [
  ['POST', 'auth/login', 'auth'],
  ['POST', 'auth/register', 'auth'],
  ['PUT', 'customer/me/password', 'commerce'],
  ['POST', 'cart/discount-code', 'commerce'],
  ['POST', 'payment/initiate', 'psp'],
]) {
  test(
    `${method} ${path} is limited per shopper, also with the internal secret`,
    { skip: skipWithout(category) },
    async () => {
      // Refused for its missing CSRF token, but counted
      const send = async (client) => {
        const headers = {
          'x-stand-in-client': client,
          'x-bff-internal-secret': SECRET,
        }
        const url = `${limited.router.url}/${path}`
        return (await fetch(url, { method, headers })).status
      }
      assert.equal(await send('203.0.113.4'), 403)
      assert.equal(await send('203.0.113.4'), 429)
      assert.equal(await send('203.0.113.5'), 403)
    }
  )
}

test(
  "auth logs hash the shopper's address, whatever the shopper claims",
  { skip: skipWithout('auth') },
  async (t) => {
    const open = await start({
      BFF_RATE_LIMIT_ENABLED: 'false',
      BFF_TRUSTED_PROXIES: '127.0.0.1',
    })
    t.after(open.stop)

    const { ipHash } = await failedSignIn(open, '203.0.113.6')
    const claimed = await failedSignIn(open, '203.0.113.6', '198.51.100.5')
    const other = await failedSignIn(open, '203.0.113.7', '203.0.113.6')

    assert.match(ipHash, /^[0-9a-f]{16}$/)
    assert.equal(claimed.ipHash, ipHash)
    assert.notEqual(other.ipHash, ipHash)
  }
)

test(
  'without the setting no forwarded address is believed',
  { skip },
  async (t) => {
    const { router, stop } = await start({ ...LIMITS, BFF_TRUSTED_PROXIES: '' })
    t.after(stop)

    assert.equal(await readAs(router, '203.0.113.8'), 200)
    assert.equal(await readAs(router, '203.0.113.9'), 429)
  }
)

test(
  'a bad entry stops the start and names the setting',
  { skip },
  async () => {
    await assert.rejects(
      startBff({ BFF_TRUSTED_PROXIES: 'loopback, 1' }).then((bff) =>
        bff.stop()
      ),
      /exited \(1\)[^]*BFF_TRUSTED_PROXIES[^]*\\"1\\"/
    )
  }
)

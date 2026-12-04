// The session cookie, encrypted for real (JWE): it must fit the 4 KB a browser keeps per cookie, with several
// providers' sessions as a demo visitor collects them, and it never holds an ID token. Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { useStandIns } from './support/stand-ins.cjs'

// The token storage loads the shop, which starts only with its vendors' variables set
useStandIns((await import('@config/shop')).installed)

const { TokenStorageService } =
  await import('../dist/common/token-management/token-storage.service.js')
const { TokenEncryptionService } =
  await import('../dist/common/token-management/token-encryption.service.js')

const keys = {
  JWT_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  JWT_SIGNING_KEY: randomBytes(32).toString('base64'),
}
const encryption = new TokenEncryptionService(
  { getOrThrow: (name) => keys[name] },
  { setContext() {}, error() {}, warn() {} }
)
const DAY = 24 * 60 * 60 * 1000
const b64 = (n) => randomBytes(n).toString('base64url')
/** An RS256 JWT with claims, like an outside provider (Auth0) issues: about 1.1 KB. */
const jwt = () =>
  ['eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9', b64(700), b64(256)].join('.')
const outsideTokens = () => ({
  accessToken: jwt(),
  refreshToken: b64(48),
  idToken: jwt(),
  expiresIn: 86400,
})
const entry = (accessToken, refreshToken, usedAt = 1) => ({
  accessToken,
  accessExpiresAt: Date.now() + DAY,
  refreshToken,
  isAuthenticated: true,
  usedAt,
})
const MOCK = () => entry(b64(24), b64(24))
const COMMERCETOOLS = () => entry(b64(24), `shopin-demo:${b64(32)}`)
const OUTSIDE = (usedAt) => entry(jwt(), b64(48), usedAt)

/** A browser that already holds `session`, and the BFF's storage for the shop's auth integration (mock). */
async function browser(session) {
  const jar = new Map()
  if (session) {
    jar.set(
      'session',
      `0_mock.${await encryption.encrypt({ customers: {}, guests: {}, ...session }, DAY)}`
    )
  }
  const cookies = {
    getCookie: (name) => jar.get(name),
    setCookie: (name, value) => jar.set(name, value),
    clearCookie: (name) => jar.delete(name),
    createCookieOptions: (maxAge) => ({ maxAge }),
  }
  return {
    jar,
    service: new TokenStorageService(cookies, encryption, {
      selection: { commerce: 'mock', auth: 'mock' },
    }),
  }
}

// name=value plus the attributes the BFF sets, as the browser counts them
const header = (jar) =>
  `session=${jar.get('session')}; Max-Age=17280000; Path=/; Expires=Wed, 19 Jun 2027 10:00:00 GMT; HttpOnly; Secure; SameSite=Strict`

const sessionIn = async (jar) =>
  encryption.decrypt(jar.get('session').split('.').slice(1).join('.'))

for (const [name, before, signIn] of [
  ['the shop with one outside provider', undefined, outsideTokens],
  [
    'a demo visitor with mock and commercetools',
    { vault: { commercetools: COMMERCETOOLS() } },
    () => ({ ...MOCK(), expiresIn: 86400 }),
  ],
  [
    'a demo visitor with mock, commercetools and an outside provider',
    {
      vault: { commercetools: COMMERCETOOLS(), auth0: OUTSIDE() },
      customers: { commercetools: { customerId: randomUUID(), via: 'auth0' } },
    },
    () => ({ ...MOCK(), expiresIn: 86400 }),
  ],
]) {
  test(`the session cookie of ${name} stays under 4 KB, every sign-in kept`, async () => {
    const { jar, service } = await browser(before)
    await service.setTokens(signIn(), true)
    await service.linkCustomer(randomUUID())

    const cookie = header(jar)
    assert.ok(cookie.length < 4096, `${cookie.length} bytes`)
    const session = await sessionIn(jar)
    assert.deepEqual(
      Object.keys(session.vault).sort(),
      ['mock', ...Object.keys(before?.vault ?? {})].sort()
    )
  })
}

test('a session that would pass 4 KB gives up the least recently used other sign-in, and keeps the active one', async () => {
  const { jar, service } = await browser({
    vault: { a: OUTSIDE(1), b: OUTSIDE(3), c: OUTSIDE(2) },
    customers: { commercetools: { customerId: 'linked-by-a', via: 'a' } },
  })
  await service.setTokens({ ...MOCK(), expiresIn: 86400 }, true)

  assert.ok(header(jar).length <= 4096, `${header(jar).length} bytes`)
  const session = await sessionIn(jar)
  // two outside providers' sessions do not fit beside a third: a (least recently used) went first, with the
  // customer it linked, then c; the active one and the most recent, b, stay
  assert.deepEqual(Object.keys(session.vault).sort(), ['b', 'mock'])
  assert.deepEqual(session.customers, {})
})

test('the active sign-in is never given up, even when it alone is too big', async () => {
  const { jar, service } = await browser({
    vault: { commercetools: COMMERCETOOLS() },
  })
  await service.setTokens(
    { accessToken: b64(4000), refreshToken: b64(48), expiresIn: 86400 },
    true
  )

  assert.deepEqual(Object.keys((await sessionIn(jar)).vault), ['mock'])
})

test('the session cookie keeps no ID token', async () => {
  const { jar, service } = await browser()
  const tokens = outsideTokens()
  await service.setTokens(tokens, true)

  const session = await sessionIn(jar)
  assert.deepEqual(Object.keys(session.vault.mock).sort(), [
    'accessExpiresAt',
    'accessToken',
    'isAuthenticated',
    'refreshToken',
    'usedAt',
  ])
  assert.ok(!JSON.stringify(session).includes(tokens.idToken))
})

// How a session ends, over HTTP on the built BFF with the mock's own sign-in: sign-out, a new password, the maximum
// lifetime. A "copy" is a browser with the cookies as they were before. Run after `nest build`.
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

// Longer than the mock's access token (48 hours), so a session can refresh before it ends
const HOUR = 3_600_000
process.env.SESSION_MAX_LIFETIME_HOURS = '72'
process.env.MOCK_AUTH_TEST_INBOX = 'true'
const { cases, server } = await nestApp(['commerce', 'psp', 'auth'], {
  errorFilter: true,
})
const PASSWORD = 'Secret123!'

const signIn = async (email, password = PASSWORD) => {
  const device = browser(server)
  const { status } = await device.send('post', '/bff/auth/login', {
    email,
    password,
  })
  assert.equal(status, 200)
  return device
}

/** A new account, signed in on one device. */
async function account() {
  const email = `end-${randomUUID()}@example.com`
  const guest = browser(server)
  const { body } = await guest.send('post', '/bff/auth/register', {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
  })
  await guest.send('post', '/bff/auth/confirm-email', {
    tokenValue: body.emailToken,
  })
  return { email, device: await signIn(email) }
}

const copyOf = ({ jar }) => browser(server, new Map(jar))
const me = (device) => device.send('get', '/bff/customer/me')

async function assertSignedIn(device, email) {
  assert.equal((await me(device)).body?.email, email)
}
/** The first request may answer 401 (a refused token); from then on the device is a guest. */
async function assertSignedOut(device) {
  const first = await me(device)
  assert.ok([200, 401].includes(first.status), `answered ${first.status}`)
  assert.ok(!first.body?.email, 'still signed in')
  const next = await me(device)
  assert.equal(next.status, 200)
  assert.ok(!next.body?.email, 'still signed in')
}

test('a copied cookie is refused after sign-out', cases, async () => {
  const { email, device } = await account()
  const copy = copyOf(device)
  await assertSignedIn(copy, email)

  assert.ok((await device.send('post', '/bff/auth/logout', {})).status < 300)

  await assertSignedOut(copy)
})

test(
  'a copied cookie that refreshed first is refused after sign-out',
  cases,
  async () => {
    const { email, device } = await account()
    const copy = copyOf(device)
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 49 * HOUR })
    try {
      await assertSignedIn(copy, email)
      assert.notEqual(copy.jar.get('session'), device.jar.get('session'))

      assert.ok(
        (await device.send('post', '/bff/auth/logout', {})).status < 300
      )

      await assertSignedOut(copy)
    } finally {
      mock.timers.reset()
    }
  }
)

test('a new password ends the other devices', cases, async () => {
  const { email, device } = await account()
  const other = await signIn(email)

  const wrong = await device.send('put', '/bff/customer/me/password', {
    currentPassword: 'Wrong123!',
    newPassword: 'Changed123!',
  })
  assert.equal(wrong.status, 400)
  await assertSignedIn(other, email)

  const changed = await device.send('put', '/bff/customer/me/password', {
    currentPassword: PASSWORD,
    newPassword: 'Changed123!',
  })
  assert.equal(changed.status, 200)
  await assertSignedOut(other)
  await assertSignedIn(await signIn(email, 'Changed123!'), email)
})

test('a password reset ends every device', cases, async () => {
  const { email, device } = await account()
  const guest = browser(server)
  await guest.send('post', '/bff/auth/forgot-password', { email })
  const { body } = await guest.send(
    'get',
    `/bff/mock-auth/inbox/password-reset?email=${encodeURIComponent(email)}`
  )
  const reset = await guest.send('post', '/bff/auth/reset-password', {
    tokenValue: body.token,
    newPassword: 'Changed123!',
  })
  assert.deepEqual(reset.body, { success: true })

  await assertSignedOut(device)
})

test('a tampered cookie is a guest, and is cleared', cases, async () => {
  const { device } = await account()
  const session = device.jar.get('session')
  // in the encryption's authentication tag: the content is intact, only the check can refuse it
  const at = session.length - 20
  device.jar.set(
    'session',
    session.slice(0, at) +
      (session[at] === 'A' ? 'B' : 'A') +
      session.slice(at + 1)
  )
  const { status, body } = await me(device)
  assert.equal(status, 200)
  assert.ok(!body?.email, 'still signed in')
  assert.ok(!device.jar.get('session'), 'the cookie is kept')
})

test(
  'a session ends after the configured lifetime; the cart is back after signing in again',
  cases,
  async () => {
    const { email, device } = await account()
    const added = await device.send('post', '/bff/cart/items', {
      productId: 'kept-product',
      quantity: 2,
    })
    assert.equal(added.status, 201)

    const now = Date.now()
    mock.timers.enable({ apis: ['Date'], now: now + 71.9 * HOUR })
    try {
      await assertSignedIn(device, email)
      mock.timers.setTime(now + 72 * HOUR + 1000)
      await assertSignedOut(device)
      const signedOut = await device.send('get', '/bff/cart')
      assert.ok(!signedOut.body?.lineItems?.length, 'the cart is still shown')

      const { body } = await (await signIn(email)).send('get', '/bff/cart')
      assert.deepEqual(
        body.lineItems.map((line) => [line.productId, line.quantity]),
        [['kept-product', 2]]
      )
    } finally {
      mock.timers.reset()
    }
  }
)

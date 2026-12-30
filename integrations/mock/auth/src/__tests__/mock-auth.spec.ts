import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import {
  MockAnonymousSessionService,
  MockConfirmEmailService,
  MockEndSignInService,
  MockForgotPasswordService,
  MockGenerateEmailTokenService,
  MOCK_AUTH_TEST_INBOX,
  MockAuthModule,
  MockLoginService,
  MockLogoutService,
  MockRefreshTokenService,
  MockRegisterService,
  MockResetPasswordService,
  readPasswordResetMail,
} from '..'
import {
  MockSessionService,
  findCustomerByEmail,
  getSessionCustomerId,
  getSessionId,
  onSignIn,
  onSignUp,
} from '@integrations/mock-core'

const PASSWORD = 'Secret123!'

function createServices() {
  let accessToken: string | undefined
  const sessions = new MockSessionService({
    getAccessToken: async () => accessToken,
  } as never)

  return {
    useToken: (token?: string) => {
      accessToken = token
    },
    anonymous: new MockAnonymousSessionService(),
    register: new MockRegisterService(sessions),
    emailToken: new MockGenerateEmailTokenService(),
    confirm: new MockConfirmEmailService(),
    login: new MockLoginService(sessions),
    logout: new MockLogoutService(),
    refresh: new MockRefreshTokenService(),
    forgot: new MockForgotPasswordService(),
    reset: new MockResetPasswordService(),
    endSignIn: new MockEndSignInService(),
  }
}

/** The customer a token's session belongs to, read from the shared mock store. */
const customerOf = (accessToken?: string) =>
  getSessionCustomerId(getSessionId(accessToken))

let counter = 0
const uniqueEmail = () => `mock-auth-${Date.now()}-${counter++}@example.com`

async function registerVerified(
  services: ReturnType<typeof createServices>,
  email: string
) {
  await services.register.register({
    firstName: 'Ada',
    lastName: 'Lovelace',
    email,
    password: PASSWORD,
    acceptTerms: true,
  })
  const { emailToken } = await services.emailToken.generateEmailToken({ email })
  await services.confirm.confirmEmail({ tokenValue: emailToken ?? '' })
}

describe('mock auth services', () => {
  it('blocks sign-in until the email is confirmed', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await services.register.register({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      password: PASSWORD,
      acceptTerms: true,
    })

    await assert.rejects(services.login.login({ email, password: PASSWORD }), {
      status: 403,
    })

    const { emailToken } = await services.emailToken.generateEmailToken({
      email,
    })
    assert.deepEqual(
      await services.confirm.confirmEmail({ tokenValue: emailToken ?? '' }),
      { success: true }
    )
    assert.partialDeepStrictEqual(
      await services.login.login({ email, password: PASSWORD }),
      { success: true }
    )
  })

  it('rejects a wrong password and a taken email', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)

    await assert.rejects(services.login.login({ email, password: 'wrong' }), {
      status: 401,
    })
    await assert.rejects(
      services.register.register({
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: email.toUpperCase(),
        password: PASSWORD,
        acceptTerms: true,
      }),
      { status: 409 }
    )
  })

  it('registers one customer when two sign-ups for an email arrive together', async () => {
    const services = createServices()
    const signUp = {
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: uniqueEmail(),
      password: PASSWORD,
      acceptTerms: true,
    }

    const results = await Promise.allSettled([
      services.register.register(signUp),
      services.register.register(signUp),
    ])

    assert.deepEqual(results.map((r) => r.status).sort(), [
      'fulfilled',
      'rejected',
    ])
    const rejected = results.find((r) => r.status === 'rejected')
    // the reason is an HttpException: partialDeepStrictEqual would compare its prototype too
    assert.equal(rejected?.reason?.status, 409)
  })

  it('reports an unknown confirmation token as invalid', async () => {
    const services = createServices()

    assert.deepEqual(
      await services.confirm.confirmEmail({ tokenValue: 'nope' }),
      {
        success: false,
        statusCode: 400,
        message: 'token_invalid',
      }
    )
  })

  it('keeps the customer signed in across a token refresh', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const { refreshToken } = await services.login.login({
      email,
      password: PASSWORD,
    })

    const refreshed = await services.refresh.refreshToken({ refreshToken })

    assert.equal(
      customerOf(refreshed.accessToken),
      findCustomerByEmail(email)?.id
    )
    await assert.rejects(services.refresh.refreshToken({ refreshToken }), {
      status: 401,
    })
  })

  it('resets the password with a reset token', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)

    await services.forgot.forgotPassword({ email })
    await services.reset.resetPassword({
      tokenValue: readPasswordResetMail(email) ?? '',
      newPassword: 'NewSecret456!',
    })

    assert.partialDeepStrictEqual(
      await services.login.login({ email, password: 'NewSecret456!' }),
      { success: true }
    )
  })
})

describe('the test inbox, as Nest wires MockAuthModule', () => {
  let app: INestApplication | undefined
  afterEach(async () => {
    delete process.env[MOCK_AUTH_TEST_INBOX]
    await app?.close()
  })

  /** Starts the inbox with MOCK_AUTH_TEST_INBOX set to `value` (unset when undefined); returns a GET of its route. */
  async function inbox(value?: string) {
    if (value === undefined) {
      delete process.env[MOCK_AUTH_TEST_INBOX]
    } else {
      process.env[MOCK_AUTH_TEST_INBOX] = value
    }
    const module = Test.createTestingModule({ imports: [MockAuthModule] })
    app = (await module.compile()).createNestApplication({ logger: false })
    await app.listen(0)
    const url = `${await app.getUrl()}/mock-auth/inbox/password-reset`
    return async (email = '') => {
      const res = await fetch(`${url}?email=${encodeURIComponent(email)}`)
      return {
        status: res.status,
        cacheControl: res.headers.get('cache-control'),
        body: await res.json(),
      }
    }
  }

  it('serves the latest reset token, for the address in any case', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    await services.forgot.forgotPassword({ email })
    const firstToken = readPasswordResetMail(email)
    await services.forgot.forgotPassword({ email })
    const latestToken = readPasswordResetMail(email)
    assert.notEqual(latestToken, firstToken)

    assert.deepEqual(await (await inbox('true'))(email.toUpperCase()), {
      status: 200,
      cacheControl: 'no-store',
      body: { token: latestToken },
    })
  })

  it('has no reset mail for an unknown address', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await services.forgot.forgotPassword({ email })
    const get = await inbox('true')
    const noMail = {
      statusCode: 404,
      message: 'No password reset mail to this address',
    }

    assert.partialDeepStrictEqual(await get(email), {
      status: 404,
      body: noMail,
    })
    assert.partialDeepStrictEqual(await get(), { status: 404, body: noMail })
  })

  for (const [name, value] of [
    ['unset', undefined],
    ['empty', ''],
    ['1', '1'],
    ['TRUE', 'TRUE'],
    ['false', 'false'],
  ]) {
    it(`answers a bare 404 with a reset mail waiting, when it is ${name}`, async () => {
      const services = createServices()
      const email = uniqueEmail()
      await registerVerified(services, email)
      await services.forgot.forgotPassword({ email })

      assert.deepEqual(await (await inbox(value))(email), {
        status: 404,
        cacheControl: null,
        body: { statusCode: 404, message: 'Not Found' },
      })
    })
  }
})

describe('loading the package', () => {
  it('starts no timer', (t) => {
    const timers = ['setTimeout', 'setInterval', 'setImmediate'].map((name) =>
      t.mock.method(globalThis, name as 'setTimeout')
    )
    // Evaluate the package afresh, as the BFF does at startup
    const load = createRequire(__filename)
    const root = dirname(load.resolve('..'))
    for (const key of Object.keys(load.cache)) {
      if (key.startsWith(root) && !key.includes('__tests__')) {
        delete load.cache[key]
      }
    }

    load('..')

    assert.equal(
      timers.reduce((sum, timer) => sum + timer.mock.callCount(), 0),
      0
    )
  })
})

describe('mock sessions at sign-in and sign-out', () => {
  it("gives the new account a copy of the guest's carts at sign-up, and keeps the guest signed in as a guest", async () => {
    const services = createServices()
    const copied: [string, string][] = []
    onSignUp((guestSessionId, customerId) =>
      copied.push([guestSessionId, customerId])
    )
    const guest = await services.anonymous.createAnonymousSession()
    const guestSessionId = getSessionId(guest.accessToken)
    services.useToken(guest.accessToken)
    const email = uniqueEmail()

    const result = await services.register.register({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      password: PASSWORD,
      acceptTerms: true,
    })

    assert.deepEqual(result, { success: true })
    assert.deepEqual(copied, [[guestSessionId, findCustomerByEmail(email)?.id]])
    assert.equal(getSessionId(guest.accessToken), guestSessionId)
    assert.equal(customerOf(guest.accessToken), undefined)
  })

  it("copies nothing at sign-up from a customer's session", async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const signedIn = await services.login.login({ email, password: PASSWORD })
    services.useToken(signedIn.accessToken)
    const copied: unknown[] = []
    onSignUp((...args) => copied.push(args))

    await services.register.register({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: uniqueEmail(),
      password: PASSWORD,
      acceptTerms: true,
    })

    assert.deepEqual(copied, [])
    assert.equal(
      customerOf(signedIn.accessToken),
      findCustomerByEmail(email)?.id
    )
  })

  it('hands what the guest owns over to the customer at sign-in', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const handedOver: [string, string][] = []
    onSignIn((guestSessionId, customerId) =>
      handedOver.push([guestSessionId, customerId])
    )
    const guest = await services.anonymous.createAnonymousSession()
    const guestSessionId = getSessionId(guest.accessToken)
    services.useToken(guest.accessToken)

    const signedIn = await services.login.login({ email, password: PASSWORD })

    assert.deepEqual(handedOver, [
      [guestSessionId, findCustomerByEmail(email)?.id],
    ])
    assert.equal(
      customerOf(signedIn.accessToken),
      findCustomerByEmail(email)?.id
    )
  })

  it('stops the guest token from working after sign-in', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const guest = await services.anonymous.createAnonymousSession()
    services.useToken(guest.accessToken)

    await services.login.login({ email, password: PASSWORD })

    assert.equal(getSessionId(guest.accessToken), undefined)
    await assert.rejects(
      services.refresh.refreshToken({ refreshToken: guest.refreshToken }),
      { status: 401 }
    )
  })

  it('ends the whole session at sign-out', async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const signedIn = await services.login.login({ email, password: PASSWORD })
    services.useToken(signedIn.accessToken)

    await services.logout.logout(signedIn)

    assert.equal(getSessionId(signedIn.accessToken), undefined)
    await assert.rejects(
      services.refresh.refreshToken({ refreshToken: signedIn.refreshToken }),
      { status: 401 }
    )
  })

  it("ends the customer's sign-in on every device, and nobody else's", async () => {
    const services = createServices()
    const email = uniqueEmail()
    await registerVerified(services, email)
    const here = await services.login.login({ email, password: PASSWORD })
    const elsewhere = await services.login.login({ email, password: PASSWORD })
    const otherEmail = uniqueEmail()
    await registerVerified(services, otherEmail)
    const other = await services.login.login({
      email: otherEmail,
      password: PASSWORD,
    })

    await services.endSignIn.endSignIn(here)

    for (const session of [here, elsewhere]) {
      assert.equal(getSessionId(session.accessToken), undefined)
      await assert.rejects(
        services.refresh.refreshToken({ refreshToken: session.refreshToken }),
        { status: 401 }
      )
    }
    assert.equal(
      customerOf(other.accessToken),
      findCustomerByEmail(otherEmail)?.id
    )
  })
})

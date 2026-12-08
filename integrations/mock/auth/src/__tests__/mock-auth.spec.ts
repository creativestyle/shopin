import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import {
  MockAnonymousSessionService,
  MockConfirmEmailService,
  MockForgotPasswordService,
  MockGenerateEmailTokenService,
  MockInboxController,
  MOCK_AUTH_TEST_INBOX,
  MockLoginService,
  MockLogoutService,
  MockRefreshTokenService,
  MockRegisterService,
  MockResetPasswordService,
  isTestInboxOn,
} from '..'
import {
  MockSessionService,
  findCustomerByEmail,
  getSessionCustomerId,
  getSessionId,
  onSignIn,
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
    register: new MockRegisterService(),
    emailToken: new MockGenerateEmailTokenService(),
    confirm: new MockConfirmEmailService(),
    login: new MockLoginService(sessions),
    logout: new MockLogoutService(),
    refresh: new MockRefreshTokenService(),
    forgot: new MockForgotPasswordService(),
    reset: new MockResetPasswordService(),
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

    const { passwordResetToken } = await services.forgot.forgotPassword({
      email,
    })
    await services.reset.resetPassword({
      tokenValue: passwordResetToken ?? '',
      newPassword: 'NewSecret456!',
    })

    assert.partialDeepStrictEqual(
      await services.login.login({ email, password: 'NewSecret456!' }),
      { success: true }
    )
  })

  it('puts the latest reset token into the inbox, for the address in any case', async () => {
    const services = createServices()
    const inbox = new MockInboxController()
    const email = uniqueEmail()
    await registerVerified(services, email)

    await services.forgot.forgotPassword({ email })
    const { passwordResetToken } = await services.forgot.forgotPassword({
      email,
    })

    assert.deepEqual(inbox.passwordReset(email.toUpperCase()), {
      token: passwordResetToken,
    })
  })

  it('has no reset mail for an unknown address', async () => {
    const services = createServices()
    const inbox = new MockInboxController()
    const email = uniqueEmail()

    await services.forgot.forgotPassword({ email })

    assert.throws(() => inbox.passwordReset(email), NotFoundException)
    assert.throws(() => inbox.passwordReset(), NotFoundException)
  })
})

describe('isTestInboxOn', () => {
  it('serves the inbox only for the exact value true', () => {
    assert.equal(isTestInboxOn({ [MOCK_AUTH_TEST_INBOX]: 'true' }), true)
  })

  for (const [name, value] of [
    ['unset', undefined],
    ['empty', ''],
    ['1', '1'],
    ['TRUE', 'TRUE'],
    ['false', 'false'],
  ]) {
    it(`keeps the inbox off when the variable is ${name}`, () => {
      assert.equal(isTestInboxOn({ [MOCK_AUTH_TEST_INBOX]: value }), false)
    })
  }
})

describe('mock sessions at sign-in and sign-out', () => {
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
})

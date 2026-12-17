import { describe, it, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ConflictException } from '@nestjs/common'
import {
  CommercetoolsConfirmEmailService,
  CommercetoolsErrorMatcher,
  CommercetoolsRegisterService,
  CommercetoolsResetPasswordService,
} from '..'
import { ConfirmEmailResponseSchema } from '@core/contracts/auth/confirm-email'
import { ResetPasswordResponseSchema } from '@core/contracts/auth/reset-password'

const REQUEST = {
  email: 'john@example.com',
  password: 'secret123',
  firstName: 'John',
  lastName: 'Doe',
  acceptTerms: true,
}

/** An execute() that rejects with `error`, as the platform call would. */
const rejecting = (error: unknown) => () => Promise.reject(error)

const prices = { typeId: 'channel', id: 'store-prices' }
const stock = { typeId: 'channel', id: 'store-stock' }

/** A guest cart as the guest's token reads it: in `store` or none, with these lines. */
const guestCart = (
  currencyCode: string,
  store: string | undefined,
  lines: [string, number, string?][]
) => ({
  totalPrice: { currencyCode },
  country: currencyCode === 'USD' ? 'US' : 'DE',
  inventoryMode: 'None',
  shippingMode: 'Multiple',
  ...(store && { store: { typeId: 'store', key: store } }),
  lineItems: lines.map(([productId, quantity, mode]) => ({
    productId,
    variant: { id: 1 },
    quantity,
    lineItemMode: mode ?? 'Standard',
    distributionChannel: prices,
    supplyChannel: stock,
  })),
})

/** What the token clients saw: the guest's cart reads, and the carts made, with whose token and in which store. */
const platform = {
  guestCarts: [] as unknown[],
  reads: [] as { token: string; where: unknown }[],
  made: [] as { token: string; store?: string; body: unknown }[],
  /** The errors the next copies reject with, in turn; none left, a copy is made. */
  failMaking: [] as unknown[],
}

// The package's index re-exports createTokenClient as a getter that reads the defining module on every call
const tokenClientModule: {
  createTokenClient: (options: { accessToken: string }) => unknown
} = createRequire(__filename)(
  join(
    dirname(require.resolve('@integrations/commercetools-core')),
    'token-client.js'
  )
)
mock.method(
  tokenClientModule,
  'createTokenClient',
  ({ accessToken: token }: { accessToken: string }) => {
    const me = (store?: string) => ({
      carts: () => ({
        get: ({ queryArgs }: { queryArgs: { where: unknown } }) => ({
          execute: async () => {
            platform.reads.push({ token, where: queryArgs.where })
            return { body: { results: platform.guestCarts } }
          },
        }),
        post: ({ body }: { body: unknown }) => ({
          execute: async () => {
            const refusal = platform.failMaking.shift()
            if (refusal) {
              throw refusal
            }
            platform.made.push({ token, ...(store && { store }), body })
            return { body: {} }
          },
        }),
      }),
    })
    return {
      me: () => me(),
      inStoreKeyWithStoreKeyValue: ({ storeKey }: { storeKey: string }) => ({
        me: () => me(storeKey),
      }),
    }
  }
)

/** The service, its project-API sign-ups, customer token requests and warnings, with a session: a guest's, a
 * customer's, or none; `tokenRefusal`, the error the new customer's token request rejects with. */
function createService(
  execute: () => Promise<unknown>,
  session?: { token: string; signedIn: boolean },
  tokenRefusal?: unknown
) {
  const posted: unknown[] = []
  const post = ({ body }: { body: unknown }) => ({
    execute: () => {
      posted.push(body)
      return execute()
    },
  })
  const tokenRequests: unknown[] = []
  const logger = { setContext: mock.fn(), warn: mock.fn() }
  const service = new CommercetoolsRegisterService(
    { customers: () => ({ post }) } as never,
    {
      getProjectKey: () => 'shop',
      requestToken: async (options: unknown) => {
        tokenRequests.push(options)
        if (tokenRefusal) {
          throw tokenRefusal
        }
        return { accessToken: 'customer-token' }
      },
    } as never,
    { getOrThrow: () => 'https://api.example' } as never,
    logger as never,
    {
      getAccessToken: async () => session?.token,
      getAuthStatus: async () => session?.signedIn,
    } as never
  )
  return { service, posted, tokenRequests, logger }
}

const created = async () => ({ body: {} })
const guest = { token: 'guest-token', signedIn: false }

describe('CommercetoolsRegisterService.register', () => {
  beforeEach(() => {
    platform.guestCarts = []
    platform.reads = []
    platform.made = []
    platform.failMaking = []
  })

  it("signs up through the project API, then gives the new account a copy of each guest cart, made with its own token in the cart's store: its own lines, with their channels", async () => {
    platform.guestCarts = [
      guestCart('USD', 'b2c-retail-store', [
        ['shirt', 2],
        ['socks', 1, 'GiftLineItem'],
      ]),
      guestCart('EUR', undefined, [['cap', 1]]),
    ]
    const { service, posted, tokenRequests } = createService(created, guest)

    const result = await service.register({ ...REQUEST, dateOfBirth: '' })

    assert.deepEqual(result, { success: true })
    assert.deepEqual(posted, [
      {
        email: REQUEST.email,
        password: REQUEST.password,
        firstName: REQUEST.firstName,
        lastName: REQUEST.lastName,
      },
    ])
    assert.deepEqual(platform.reads, [
      {
        token: 'guest-token',
        where: ['cartState="Active"', 'customerId is not defined'],
      },
    ])
    assert.partialDeepStrictEqual(tokenRequests, [
      {
        grantType: 'password',
        endpoint: 'oauth/shop/customers/token',
        formData: { username: REQUEST.email, password: REQUEST.password },
      },
    ])
    const line = (productId: string) => ({
      productId,
      variantId: 1,
      quantity: productId === 'shirt' ? 2 : 1,
      distributionChannel: { typeId: 'channel', id: 'store-prices' },
      supplyChannel: { typeId: 'channel', id: 'store-stock' },
    })
    assert.deepEqual(platform.made, [
      {
        token: 'customer-token',
        store: 'b2c-retail-store',
        body: {
          currency: 'USD',
          country: 'US',
          inventoryMode: 'None',
          shippingMode: 'Multiple',
          lineItems: [line('shirt')],
        },
      },
      {
        token: 'customer-token',
        body: {
          currency: 'EUR',
          country: 'DE',
          inventoryMode: 'None',
          shippingMode: 'Multiple',
          lineItems: [line('cap')],
        },
      },
    ])
  })

  it("reads no carts and asks for no token without a guest session, or from a customer's session", async () => {
    platform.guestCarts = [guestCart('USD', undefined, [['shirt', 1]])]

    for (const session of [
      undefined,
      { token: 'customer-token', signedIn: true },
    ]) {
      const { service, posted, tokenRequests } = createService(created, session)
      assert.deepEqual(await service.register(REQUEST), { success: true })
      assert.equal(posted.length, 1)
      assert.deepEqual(tokenRequests, [])
    }
    assert.deepEqual(platform.reads, [])
    assert.deepEqual(platform.made, [])
  })

  it('copies nothing from guest carts without lines of their own', async () => {
    platform.guestCarts = [
      guestCart('USD', undefined, [['gift', 1, 'GiftLineItem']]),
    ]
    const { service, tokenRequests } = createService(created, guest)

    assert.deepEqual(await service.register(REQUEST), { success: true })
    assert.equal(platform.reads.length, 1)
    assert.deepEqual(tokenRequests, [])
    assert.deepEqual(platform.made, [])
  })

  it('keeps the sign-up when the new customer gets no token, logs it, and copies nothing', async () => {
    platform.guestCarts = [guestCart('USD', undefined, [['shirt', 1]])]
    const { service, tokenRequests, logger } = createService(
      created,
      guest,
      new Error('400 CT OAuth error at oauth/shop/customers/token')
    )

    assert.deepEqual(await service.register(REQUEST), { success: true })
    assert.equal(tokenRequests.length, 1)
    assert.equal(logger.warn.mock.callCount(), 1)
    assert.deepEqual(platform.made, [])
  })

  it("keeps the sign-up when a copy fails, logs it, and still copies the guest's other carts", async () => {
    platform.guestCarts = [
      guestCart('USD', 'b2c-retail-store', [['shirt', 1]]),
      guestCart('EUR', undefined, [['cap', 1]]),
    ]
    platform.failMaking = [{ statusCode: 400 }]
    const { service, logger } = createService(created, guest)

    assert.deepEqual(await service.register(REQUEST), { success: true })
    assert.equal(logger.warn.mock.callCount(), 1)
    assert.deepEqual(
      platform.made.map(({ body }) => (body as { currency: string }).currency),
      ['EUR']
    )
  })

  it('maps DuplicateField on email to ConflictException, and copies nothing', async () => {
    platform.guestCarts = [guestCart('USD', undefined, [['shirt', 1]])]
    const { service, tokenRequests } = createService(
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'DuplicateField', field: 'email' }] },
      }),
      guest
    )

    await assert.rejects(service.register(REQUEST), ConflictException)
    assert.deepEqual(tokenRequests, [])
    assert.deepEqual(platform.made, [])
  })

  it('rethrows a bare 409 unchanged', async () => {
    const error = { statusCode: 409 }
    const { service } = createService(rejecting(error))

    await assert.rejects(service.register(REQUEST), (thrown) => {
      assert.equal(thrown, error)
      return true
    })
  })
})

const TOKEN_NOT_FOUND = {
  statusCode: 404,
  body: { errors: [{ code: 'ResourceNotFound' }] },
}

describe('CommercetoolsErrorMatcher.isInvalidTokenError', () => {
  const matcher = new CommercetoolsErrorMatcher()

  it('matches 404 ResourceNotFound', () => {
    assert.equal(matcher.isInvalidTokenError(TOKEN_NOT_FOUND), true)
  })

  it('ignores 404 with another code or no body', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 404,
        body: { errors: [{ code: 'Other' }] },
      }),
      false
    )
    assert.equal(matcher.isInvalidTokenError({ statusCode: 404 }), false)
  })

  it('matches 400 InvalidToken', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 400,
        body: { errors: [{ code: 'InvalidToken' }] },
      }),
      true
    )
  })

  it('ignores 400 ExpiredCustomerPasswordToken', () => {
    assert.equal(
      matcher.isInvalidTokenError({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerPasswordToken' }] },
      }),
      false
    )
  })
})

function createTokenServiceDeps(
  endpoint: 'emailConfirm' | 'passwordReset',
  execute: () => Promise<unknown>
) {
  const post = () => ({ execute })
  const client = { customers: () => ({ [endpoint]: () => ({ post }) }) }
  const serverClientService = { getClient: () => client }
  const logger = { setContext: mock.fn(), error: mock.fn() }
  return {
    args: [
      serverClientService as never,
      logger as never,
      new CommercetoolsErrorMatcher(),
    ] as const,
    logger,
  }
}

describe('CommercetoolsConfirmEmailService.confirmEmail', () => {
  it('maps a spent or unknown token to token_invalid without logging', async () => {
    const { args, logger } = createTokenServiceDeps(
      'emailConfirm',
      rejecting(TOKEN_NOT_FOUND)
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
      statusCode: 400,
      message: 'token_invalid',
    })
    assert.equal(logger.error.mock.callCount(), 0)
  })

  it('logs and returns a plain failure for unrelated errors', async () => {
    const { args, logger } = createTokenServiceDeps(
      'emailConfirm',
      rejecting(new Error('network'))
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
    })
    assert.ok(logger.error.mock.callCount() > 0)
  })

  it('maps an expired email token to token_expired', async () => {
    const { args } = createTokenServiceDeps(
      'emailConfirm',
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerEmailToken' }] },
      })
    )
    const service = new CommercetoolsConfirmEmailService(...args)

    assert.deepEqual(await service.confirmEmail({ tokenValue: 'abc' }), {
      success: false,
      statusCode: 400,
      message: 'token_expired',
    })
  })
})

describe('CommercetoolsResetPasswordService.resetPassword', () => {
  it('maps a spent or unknown token to token_invalid without logging', async () => {
    const { args, logger } = createTokenServiceDeps(
      'passwordReset',
      rejecting(TOKEN_NOT_FOUND)
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      {
        success: false,
        statusCode: 400,
        message: 'token_invalid',
      }
    )
    assert.equal(logger.error.mock.callCount(), 0)
  })

  it('maps an expired password token to token_expired', async () => {
    const { args } = createTokenServiceDeps(
      'passwordReset',
      rejecting({
        statusCode: 400,
        body: { errors: [{ code: 'ExpiredCustomerPasswordToken' }] },
      })
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      {
        success: false,
        statusCode: 400,
        message: 'token_expired',
      }
    )
  })

  it('logs and returns a plain failure for unrelated errors', async () => {
    const { args, logger } = createTokenServiceDeps(
      'passwordReset',
      rejecting(new Error('network'))
    )
    const service = new CommercetoolsResetPasswordService(...args)

    assert.deepEqual(
      await service.resetPassword({
        tokenValue: 'abc',
        newPassword: 'secret123',
      }),
      { success: false }
    )
    assert.ok(logger.error.mock.callCount() > 0)
  })
})

for (const [name, schema] of [
  ['ConfirmEmailResponseSchema', ConfirmEmailResponseSchema],
  ['ResetPasswordResponseSchema', ResetPasswordResponseSchema],
] as const) {
  describe(`${name} message`, () => {
    for (const message of ['token_expired', 'token_invalid']) {
      it(`accepts ${message}`, () => {
        assert.equal(
          schema.safeParse({ success: false, message }).success,
          true
        )
      })
    }

    it('rejects any other value', () => {
      assert.equal(
        schema.safeParse({ success: false, message: 'token_used' }).success,
        false
      )
    })
  })
}

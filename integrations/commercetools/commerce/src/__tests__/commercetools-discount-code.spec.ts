import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { fakeStores } from './fake-stores'
import { Logger } from '@nestjs/common'
import {
  CartVersionConflictError,
  DiscountCodeError,
} from '@core/contracts/cart/cart'
import {
  CartService,
  findRejectedDiscountCode,
  toDiscountCodeError,
  type CartApiResponse,
} from '..'

function apiCart(
  discountCodes: { id: string; code: string; state: string }[] = []
): CartApiResponse {
  return {
    id: 'cart-1',
    version: 3,
    totalPrice: { centAmount: 2000, currencyCode: 'EUR' },
    discountCodes: discountCodes.map(({ id, code, state }) => ({
      discountCode: { typeId: 'discount-code', id, obj: { code } },
      state,
    })),
  } as CartApiResponse
}

function ctError(code: string, reason?: string) {
  return { statusCode: 400, body: { errors: [{ code, reason }] } }
}

describe('findRejectedDiscountCode', () => {
  it('returns nothing when the code matches the cart', () => {
    const cart = apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'MatchesCart' }])

    assert.equal(findRejectedDiscountCode(cart, 'SAVE10'), undefined)
  })

  it('returns nothing when the code is not on the cart', () => {
    assert.equal(findRejectedDiscountCode(apiCart(), 'SAVE10'), undefined)
  })

  for (const [state, reason] of [
    ['NotValid', 'expired'],
    ['NotActive', 'invalid'],
    ['DoesNotMatchCart', 'notApplicable'],
    ['MaxApplicationReached', 'notApplicable'],
    ['ApplicationStoppedByPreviousDiscount', 'notApplicable'],
    ['ApplicationStoppedByGroupBestDeal', 'notApplicable'],
    ['SomeFutureState', 'notApplicable'],
  ]) {
    it(`maps state ${state} to ${reason}`, () => {
      const cart = apiCart([{ id: 'dc-1', code: 'SAVE10', state }])

      assert.deepEqual(findRejectedDiscountCode(cart, 'SAVE10'), {
        id: 'dc-1',
        reason,
      })
    })
  }
})

describe('toDiscountCodeError', () => {
  it('maps TimeRangeNonApplicable to expired', () => {
    const error = toDiscountCodeError(
      ctError('DiscountCodeNonApplicable', 'TimeRangeNonApplicable')
    )

    assert.ok(error instanceof DiscountCodeError)
    assert.equal((error as DiscountCodeError).reason, 'expired')
  })

  for (const reason of ['DoesNotExist', undefined]) {
    it(`maps DiscountCodeNonApplicable with reason ${reason} to invalid`, () => {
      const error = toDiscountCodeError(
        ctError('DiscountCodeNonApplicable', reason)
      )

      assert.equal((error as DiscountCodeError).reason, 'invalid')
    })
  }

  for (const [label, input] of [
    ['another CT error', ctError('ConcurrentModification')],
    ['a plain error', new Error('network down')],
    ['undefined', undefined],
  ] as const) {
    it(`returns ${label} unchanged`, () => {
      assert.equal(toDiscountCodeError(input), input)
    })
  }
})

function createService(...postResults: (() => Promise<unknown>)[]) {
  const post =
    mock.fn<
      (request: {
        body: { version: number; actions: unknown[] }
      }) => { execute: () => Promise<unknown> } | undefined
    >()
  postResults.forEach((result, call) =>
    post.mock.mockImplementationOnce(() => ({ execute: result }), call)
  )
  const getVersion = mock.fn(async () => ({ body: apiCart() }))
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: getVersion }), post }),
      }),
    }),
  }
  const service = new CartService(
    { getClient: async () => client } as never,
    {} as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    fakeStores()
  )
  return { service, post, getVersion }
}

describe('CartService.addDiscountCode', () => {
  const sentActions = (
    post: ReturnType<typeof createService>['post'],
    call: number
  ) => post.mock.calls[call]?.arguments[0].body.actions

  afterEach(() => mock.restoreAll())

  it('returns the cart with the code marked applied when it matches', async () => {
    const { service, post } = createService(() =>
      Promise.resolve({
        body: apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'MatchesCart' }]),
      })
    )

    const cart = await service.addDiscountCode('cart-1', 'SAVE10')

    assert.deepEqual(cart.discountCodes, [
      { id: 'dc-1', code: 'SAVE10', applied: true },
    ])
    assert.equal(post.mock.callCount(), 1)
  })

  it('removes replaced codes in the same update, before adding the new one', async () => {
    const { service, post } = createService(() =>
      Promise.resolve({
        body: apiCart([{ id: 'dc-2', code: 'SAVE10', state: 'MatchesCart' }]),
      })
    )

    await service.addDiscountCode('cart-1', 'SAVE10', {
      replaceDiscountCodeIds: ['dc-1'],
    })

    assert.equal(post.mock.callCount(), 1)
    assert.deepEqual(sentActions(post, 0), [
      {
        action: 'removeDiscountCode',
        discountCode: { typeId: 'discount-code', id: 'dc-1' },
      },
      { action: 'addDiscountCode', code: 'SAVE10' },
    ])
  })

  it('sends the version the caller checked instead of re-reading it', async () => {
    const { service, post, getVersion } = createService(() =>
      Promise.resolve({
        body: apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'MatchesCart' }]),
      })
    )

    await service.addDiscountCode('cart-1', 'SAVE10', { expectedVersion: 2 })

    assert.equal(post.mock.calls[0]?.arguments[0].body.version, 2)
    assert.equal(getVersion.mock.callCount(), 0)
  })

  it('throws CartVersionConflictError when the cart moved past the checked version', async () => {
    const { service } = createService(() =>
      Promise.reject({
        statusCode: 409,
        body: { errors: [{ code: 'ConcurrentModification' }] },
      })
    )

    const error = await service
      .addDiscountCode('cart-1', 'SAVE10', { expectedVersion: 2 })
      .catch((caught: unknown) => caught)

    assert.ok(error instanceof CartVersionConflictError)
  })

  it('removes a code CT accepted but did not apply, then throws notApplicable', async () => {
    const { service, post } = createService(
      () =>
        Promise.resolve({
          body: apiCart([
            { id: 'dc-1', code: 'SAVE10', state: 'DoesNotMatchCart' },
          ]),
        }),
      () => Promise.resolve({ body: apiCart() })
    )

    const error = await service
      .addDiscountCode('cart-1', 'SAVE10')
      .catch((caught: unknown) => caught)

    assert.ok(error instanceof DiscountCodeError)
    assert.equal((error as DiscountCodeError).reason, 'notApplicable')
    assert.deepEqual(sentActions(post, 1), [
      {
        action: 'removeDiscountCode',
        discountCode: { typeId: 'discount-code', id: 'dc-1' },
      },
    ])
  })

  it('logs a failed rollback and still throws the rejection reason', async () => {
    const warn = mock.method(Logger, 'warn', () => {})
    const { service } = createService(
      () =>
        Promise.resolve({
          body: apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'NotValid' }]),
        }),
      () => Promise.reject(new Error('conflict'))
    )

    const error = await service
      .addDiscountCode('cart-1', 'SAVE10')
      .catch((caught: unknown) => caught)

    assert.equal((error as DiscountCodeError).reason, 'expired')
    assert.ok(
      calledWith(
        warn,
        (message: unknown) =>
          typeof message === 'string' && message.includes('cart-1'),
        (error: unknown) => error instanceof Error,
        'CartService'
      )
    )
  })

  it('maps a CT rejection of the action itself to a DiscountCodeError', async () => {
    const { service } = createService(() =>
      Promise.reject(ctError('DiscountCodeNonApplicable', 'DoesNotExist'))
    )

    const error = await service
      .addDiscountCode('cart-1', 'NOPE')
      .catch((caught: unknown) => caught)

    assert.equal((error as DiscountCodeError).reason, 'invalid')
  })
})

describe('CartService line writes checked against a version', () => {
  const conflict = () =>
    Promise.reject({
      statusCode: 409,
      body: { errors: [{ code: 'ConcurrentModification' }] },
    })

  afterEach(() => mock.restoreAll())

  it('sends the version the caller checked instead of re-reading it', async () => {
    const { service, post, getVersion } = createService(() =>
      Promise.resolve({ body: apiCart() })
    )

    await service.removeCartItem('cart-1', 'line-1', { expectedVersion: 2 })

    assert.equal(post.mock.calls[0]?.arguments[0].body.version, 2)
    assert.equal(getVersion.mock.callCount(), 0)
  })

  it('throws CartVersionConflictError when the cart moved past the checked version', async () => {
    const { service } = createService(conflict)

    const error = await service
      .updateCartItem('cart-1', 'line-1', 2, { expectedVersion: 2 })
      .catch((caught: unknown) => caught)

    assert.ok(error instanceof CartVersionConflictError)
  })

  it('passes a conflict on a version it read itself through unchanged', async () => {
    const { service } = createService(conflict)

    const error = await service
      .removeCartItem('cart-1', 'line-1')
      .catch((caught: unknown) => caught)

    assert.equal((error as { statusCode?: number }).statusCode, 409)
    assert.ok(!(error instanceof CartVersionConflictError))
  })
})

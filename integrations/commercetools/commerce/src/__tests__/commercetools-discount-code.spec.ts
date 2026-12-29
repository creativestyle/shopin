import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { fakeStores } from './fake-stores'
import { Logger, NotFoundException } from '@nestjs/common'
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
    totalPrice: { centAmount: 2000, currencyCode: 'EUR', fractionDigits: 2 },
    discountCodes: discountCodes.map(({ id, code, state }) => ({
      discountCode: { typeId: 'discount-code', id, obj: { code } },
      state,
    })),
  } as CartApiResponse
}

function ctError(code: string, reason?: string) {
  return { statusCode: 400, body: { errors: [{ code, reason }] } }
}

/** A CartService whose client answers the cart reads and, in turn, each POST with `postResults`. */
function createService(...postResults: (() => Promise<unknown>)[]) {
  return createServiceWithStock([], ...postResults)
}

/** As createService, its inventory holding `stock`. */
function createServiceWithStock(
  stock: unknown[],
  ...postResults: (() => Promise<unknown>)[]
) {
  const post =
    mock.fn<
      (request: {
        body: { version: number; actions: unknown[] }
      }) => { execute: () => Promise<unknown> } | undefined
    >()
  postResults.forEach((result, call) =>
    post.mock.mockImplementationOnce(() => ({ execute: result }), call)
  )
  // The first read gives version 3; any later read, after another write, version 4
  const getVersion = mock.fn(async () => ({
    body: { ...apiCart(), version: 4 },
  }))
  getVersion.mock.mockImplementationOnce(async () => ({ body: apiCart() }), 0)
  const client = {
    inStoreKeyWithStoreKeyValue: (): unknown => client,
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: getVersion }), post }),
      }),
    }),
  }
  const inventoryQuery = mock.fn(() => ({
    execute: async () => ({ body: { results: stock } }),
  }))
  const service = new CartService(
    { getClient: async () => client } as never,
    {
      getClient: () => ({
        productProjections: () => ({
          get: () => ({ execute: async () => ({ body: { results: [] } }) }),
        }),
        inventory: () => ({ get: inventoryQuery }),
      }),
    } as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    fakeStores()
  )
  return { service, post, getVersion, inventoryQuery }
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
    ['NotValid', 'outOfPeriod'],
    ['NotActive', 'inactive'],
    ['DoesNotMatchCart', 'notApplicable'],
    ['MaxApplicationReached', 'usedUp'],
    ['ApplicationStoppedByPreviousDiscount', 'notCombinable'],
    ['ApplicationStoppedByGroupBestDeal', 'notCombinable'],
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
  for (const [ctReason, reason] of [
    ['DoesNotExist', 'invalid'],
    ['TimeRangeNonApplicable', 'outOfPeriod'],
    // The API names no other reason; a code that does not apply here, e.g. one for another store
    [undefined, 'notApplicable'],
    ['SomethingElse', 'notApplicable'],
  ] as const) {
    it(`maps DiscountCodeNonApplicable with reason ${ctReason} to ${reason}`, () => {
      const error = toDiscountCodeError(
        ctError('DiscountCodeNonApplicable', ctReason)
      )

      assert.ok(error instanceof DiscountCodeError)
      assert.equal((error as DiscountCodeError).reason, reason)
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

    assert.equal((error as DiscountCodeError).reason, 'outOfPeriod')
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

const conflict = () =>
  Promise.reject({
    statusCode: 409,
    body: { errors: [{ code: 'ConcurrentModification' }] },
  })

describe('CartService line writes checked against a version', () => {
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
    const { service, post } = createService(conflict, conflict)

    const error = await service
      .removeCartItem('cart-1', 'line-1')
      .catch((caught: unknown) => caught)

    assert.equal((error as { statusCode?: number }).statusCode, 409)
    assert.ok(!(error instanceof CartVersionConflictError))
    assert.equal(post.mock.callCount(), 2)
  })
})

describe('CartService.getCart with recalculate', () => {
  const recalculated = () =>
    Promise.resolve({
      body: apiCart([
        { id: 'dc-1', code: 'OVER100', state: 'DoesNotMatchCart' },
      ]),
    })

  it('posts only a recalculate on the version it read and maps the result', async () => {
    const { service, post } = createService(recalculated)

    const cart = await service.getCart('cart-1', {
      withInventory: false,
      recalculate: true,
    })

    assert.equal(post.mock.callCount(), 1)
    assert.deepEqual(post.mock.calls[0]?.arguments[0].body, {
      version: 3,
      actions: [{ action: 'recalculate' }],
    })
    assert.deepEqual(cart.discountCodes, [
      { id: 'dc-1', code: 'OVER100', applied: false, reason: 'notApplicable' },
    ])
  })

  it('retries once after a conflict on a freshly read version, and a second conflict throws', async () => {
    const once = createService(conflict, recalculated)
    await once.service.getCart('cart-1', {
      recalculate: true,
      withInventory: false,
    })
    assert.equal(once.post.mock.callCount(), 2)
    assert.equal(once.post.mock.calls[1]?.arguments[0].body.version, 4)

    const twice = createService(conflict, conflict)
    const error = await twice.service
      .getCart('cart-1', { recalculate: true, withInventory: false })
      .catch((caught: unknown) => caught)
    assert.ok(error instanceof CartVersionConflictError)
    assert.equal(twice.post.mock.callCount(), 2)
  })

  it('does not retry any other error', async () => {
    const refused = {
      statusCode: 400,
      body: { errors: [{ code: 'InvalidOperation' }] },
    }
    const { service, post } = createService(() => Promise.reject(refused))

    const error = await service
      .getCart('cart-1', { recalculate: true, withInventory: false })
      .catch((caught: unknown) => caught)

    assert.equal(error, refused)
    assert.equal(post.mock.callCount(), 1)
  })

  it('passes any other error on the retry through unchanged', async () => {
    const failed = {
      statusCode: 500,
      body: { errors: [{ code: 'General' }] },
    }
    // A 5xx that left the version unmoved is sent once more by the write itself (#408), then passes through
    const { service, post } = createService(
      conflict,
      () => Promise.reject(failed),
      () => Promise.reject(failed)
    )

    const error = await service
      .getCart('cart-1', { recalculate: true, withInventory: false })
      .catch((caught: unknown) => caught)

    assert.equal(error, failed)
    assert.ok(!(error instanceof CartVersionConflictError))
    assert.equal(post.mock.callCount(), 3)
  })

  it('reads a cart ordered while it recalculated as gone', async () => {
    const { service } = createService(conflict, () =>
      Promise.resolve({ body: { ...apiCart(), cartState: 'Ordered' } })
    )

    const error = await service
      .getCart('cart-1', { recalculate: true, withInventory: false })
      .catch((caught: unknown) => caught)

    assert.ok(error instanceof NotFoundException)
  })

  it('reads a cart already ordered as gone, and writes nothing', async () => {
    const { service, post, getVersion } = createService()
    getVersion.mock.mockImplementationOnce(
      async () => ({ body: { ...apiCart(), cartState: 'Ordered' } }),
      0
    )

    const error = await service
      .getCart('cart-1', { recalculate: true, withInventory: false })
      .catch((caught: unknown) => caught)

    assert.ok(error instanceof NotFoundException)
    assert.equal(post.mock.callCount(), 0)
  })

  it('writes nothing without recalculate', async () => {
    const { service, post } = createService()

    await service.getCart('cart-1', { withInventory: false })

    assert.equal(post.mock.callCount(), 0)
  })
})

describe('CartService promo code answers', () => {
  // A line that tracks stock, 2 of it in the cart
  const stockedLine = {
    id: 'line-1',
    productId: 'product-1',
    name: { 'en-US': 'Shirt' },
    quantity: 2,
    variant: { id: 1, sku: 'sku-1' },
    price: {
      value: {
        type: 'centPrecision',
        centAmount: 1000,
        currencyCode: 'EUR',
        fractionDigits: 2,
      },
    },
    inventoryMode: 'TrackOnly',
  }
  const withLine = (cart: CartApiResponse) => ({
    body: { ...cart, lineItems: [stockedLine] },
  })
  const oneLeft = [{ sku: 'sku-1', availableQuantity: 1 }]

  it('carries each line’s stock after a code is applied, so a line above it still shows its note', async () => {
    const { service, inventoryQuery } = createServiceWithStock(oneLeft, () =>
      Promise.resolve(
        withLine(
          apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'MatchesCart' }])
        )
      )
    )

    const cart = await service.addDiscountCode('cart-1', 'SAVE10')

    assert.equal(cart.lineItems[0]?.maxQuantity, 1)
    assert.equal(inventoryQuery.mock.callCount(), 1)
  })

  it('carries each line’s stock after a code is removed', async () => {
    const { service } = createServiceWithStock(oneLeft, () =>
      Promise.resolve(withLine(apiCart()))
    )

    const cart = await service.removeDiscountCode('cart-1', 'dc-1')

    assert.equal(cart.lineItems[0]?.maxQuantity, 1)
  })

  it('reads no stock for the rollback of a code CT did not apply', async () => {
    const { service, inventoryQuery } = createServiceWithStock(
      oneLeft,
      () =>
        Promise.resolve(
          withLine(
            apiCart([{ id: 'dc-1', code: 'SAVE10', state: 'DoesNotMatchCart' }])
          )
        ),
      () => Promise.resolve(withLine(apiCart()))
    )

    await assert.rejects(
      service.addDiscountCode('cart-1', 'SAVE10'),
      DiscountCodeError
    )
    assert.equal(inventoryQuery.mock.callCount(), 0)
  })
})

it('rolls back a code CT did not apply at the version just answered, without another read', async () => {
  const { service, post, getVersion } = createService(
    async () => ({
      body: {
        ...apiCart([{ id: 'dc-1', code: 'OLD', state: 'DoesNotMatchCart' }]),
        version: 8,
      },
    }),
    async () => ({ body: apiCart() })
  )

  await assert.rejects(service.addDiscountCode('cart-1', 'OLD'))

  assert.equal(post.mock.calls[1]?.arguments[0].body.version, 8)
  assert.equal(getVersion.mock.callCount(), 1)
})

import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import {
  ConflictException,
  HttpException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { OrderRefusalSchema } from '@core/contracts/cart/payment-method'
import { outOfStockLines } from '@core/contracts/order/order-out-of-stock'
import { PaidOrderService } from '../services/paid-order.service'
import { DISCOUNT_EXPAND } from '../schemas/cart'

/** The lines an order was refused for stock, read from its 422; undefined for any other refusal. */
const linesOf = (error: unknown) =>
  error instanceof UnprocessableEntityException
    ? outOfStockLines(error.getResponse())
    : undefined

const money = (centAmount: number, currencyCode = 'EUR') => ({
  centAmount,
  currencyCode,
})
const amount = { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 }
const paid = { id: 'psp-1', amount, status: 'paid' as const }
const charged = {
  id: 'tx-1',
  type: 'Charge',
  state: 'Success',
  amount: { ...money(2000), fractionDigits: 2 },
}
/** The shop's mark on an attempt: a Refund it has not accepted yet, for the attempt's own provider id. */
const refundDue = (interactionId: string) => ({
  id: 'tx-2',
  type: 'Refund',
  state: 'Initial',
  amount: { ...money(2000), fractionDigits: 2 },
  interactionId,
})
/** A cart's commercetools Payments (expanded), `ct-pay-1` first: one per attempt, by the provider's id (`interfaceId`). */
const paymentInfo = (
  ...attempts: { interfaceId?: string; transactions?: object[] }[]
) => ({
  payments: attempts.map((attempt, index) => ({
    typeId: 'payment',
    id: `ct-pay-${index + 1}`,
    obj: { version: 3, ...attempt },
  })),
})
const rawCart = {
  id: 'cart-1',
  version: 7,
  totalPrice: { ...money(2000), fractionDigits: 2 },
  lineItems: [],
  paymentInfo: paymentInfo({ interfaceId: 'psp-1' }),
}
const rawOrder = {
  id: 'order-1',
  version: 1,
  orderNumber: '1001',
  createdAt: '2026-01-01T00:00:00.000Z',
  totalPrice: { ...money(2000), fractionDigits: 2 },
  lineItems: [],
  orderState: 'Open',
  paymentInfo: paymentInfo({ interfaceId: 'psp-1', transactions: [charged] }),
}

const httpError = (statusCode: number) =>
  Object.assign(new Error(`HTTP ${statusCode}`), { statusCode })

/** The project API as far as the service uses it: read a cart, record its payment, post and query orders. */
function createService({
  cart = async (): Promise<unknown> => rawCart,
  order = async (): Promise<unknown> => rawOrder,
  payment = async (): Promise<unknown> => ({}),
  payments = async (): Promise<unknown[]> => [],
  inventory = async (): Promise<unknown[]> => [],
  cartUpdate = async (): Promise<unknown> => ({}),
} = {}) {
  /** The writes in the order they were made */
  const writes: string[] = []
  const post = mock.fn<(request: unknown) => unknown>(() => {
    writes.push('order')
    return { execute: async () => ({ body: await order() }) }
  })
  const paymentPost = mock.fn<(request: unknown) => unknown>(() => {
    writes.push('payment')
    return { execute: async () => ({ body: await payment() }) }
  })
  const cartGet = mock.fn<(request: unknown) => unknown>(() => ({
    execute: async () => ({ body: await cart() }),
  }))
  const cartPost = mock.fn<(request: unknown) => unknown>(() => {
    writes.push('cart')
    return { execute: async () => ({ body: await cartUpdate() }) }
  })
  const ordersGet = mock.fn<(request: unknown) => unknown>(() => ({
    execute: async () => ({ body: { results: [await order()] } }),
  }))
  const paymentWithId = mock.fn<(key: unknown) => unknown>(() => ({
    post: paymentPost,
  }))
  const paymentsGet = mock.fn<(request: unknown) => unknown>(() => ({
    execute: async () => ({ body: { results: await payments() } }),
  }))
  const inventoryGet = mock.fn<(request: unknown) => unknown>(() => ({
    execute: async () => ({ body: { results: await inventory() } }),
  }))
  const client = {
    carts: () => ({ withId: () => ({ get: cartGet, post: cartPost }) }),
    payments: () => ({ withId: paymentWithId, get: paymentsGet }),
    orders: () => ({ post, get: ordersGet }),
    inventory: () => ({ get: inventoryGet }),
  }
  const service = new PaidOrderService(
    { getClient: () => client } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return {
    service,
    post,
    paymentPost,
    paymentWithId,
    paymentsGet,
    cartGet,
    cartPost,
    ordersGet,
    inventoryGet,
    writes,
  }
}

/** The one argument of the mock's only call */
const onlyArgument = (fn: { mock: { calls: { arguments: unknown[] }[] } }) => {
  assert.equal(fn.mock.calls.length, 1)
  return fn.mock.calls[0]!.arguments[0]
}

describe('commercetools PaidOrderService.findOrder', () => {
  it('returns the order with the payment that paid it, read through the expanded payments', async () => {
    const { service, ordersGet } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(
          { interfaceId: 'psp-0', transactions: [charged, refundDue('psp-0')] },
          { interfaceId: 'psp-1', transactions: [charged] }
        ),
      }),
    })

    const found = await service.findOrder('cart-1')

    assert.equal(found?.order.id, 'order-1')
    assert.equal(found?.paymentId, 'psp-1')
    const { queryArgs } = onlyArgument(ordersGet) as {
      queryArgs: { where: string; expand: string[] }
    }
    assert.equal(queryArgs.where, 'cart(id="cart-1")')
    assert.ok(queryArgs.expand.includes('paymentInfo.payments[*]'))
    // The confirmation names the discounts, as the checkout did
    assert.partialDeepStrictEqual(
      new Set(queryArgs.expand),
      new Set(DISCOUNT_EXPAND)
    )
  })

  it('still names the payer after a refund of its own (a return of goods)', async () => {
    const { service } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [
            charged,
            { ...refundDue('refund-77'), state: 'Success' },
          ],
        }),
      }),
    })

    assert.equal((await service.findOrder('cart-1'))?.paymentId, 'psp-1')
  })

  it('returns no payment id for an order no payment paid', async () => {
    const { service } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo({ interfaceId: 'psp-1' }),
      }),
    })

    const found = await service.findOrder('cart-1')
    assert.equal(found?.order.id, 'order-1')
    assert.ok(found && 'paymentId' in found)
    assert.equal(found.paymentId, undefined)
  })
})

describe('commercetools PaidOrderService.createOrder', () => {
  it('orders the cart at the version whose total it checked', async () => {
    const { service, post } = createService()

    const order = await service.createOrder('cart-1', paid)

    assert.equal(order?.id, 'order-1')
    assert.partialDeepStrictEqual(onlyArgument(post), {
      body: { cart: { typeId: 'cart', id: 'cart-1' }, version: 7 },
    })
  })

  for (const [status, type] of [
    ['paid', 'Charge'],
    ['authorized', 'Authorization'],
  ] as const) {
    it(`records a ${status} payment on its own attempt's Payment before ordering`, async () => {
      const { service, paymentPost, paymentWithId, writes, cartGet } =
        createService({
          cart: async () => ({
            ...rawCart,
            paymentInfo: paymentInfo(
              { interfaceId: 'psp-0' },
              { interfaceId: 'psp-1' }
            ),
          }),
        })

      await service.createOrder('cart-1', { ...paid, status })

      // The cart's payments are read expanded: their versions and interfaceIds
      const { queryArgs } = onlyArgument(cartGet) as {
        queryArgs: { expand: string[] }
      }
      assert.ok(queryArgs.expand.includes('paymentInfo.payments[*]'))

      assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-2' }))
      assert.deepEqual(onlyArgument(paymentPost), {
        body: {
          version: 3,
          actions: [
            {
              action: 'addTransaction',
              transaction: {
                type,
                amount: money(2000),
                state: 'Success',
                interactionId: 'psp-1',
              },
            },
          ],
        },
      })
      assert.deepEqual(writes, ['payment', 'order'])
    })
  }

  it('orders a cart this payment was recorded on already, without recording it twice', async () => {
    const { service, paymentPost, post } = createService({
      cart: async () => ({
        ...rawCart,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [charged],
        }),
      }),
    })

    assert.equal((await service.createOrder('cart-1', paid))?.id, 'order-1')
    assert.equal(paymentPost.mock.callCount(), 0)
    assert.equal(post.mock.callCount(), 1)
  })

  for (const [label, info] of [
    ['never started on the cart', paymentInfo({ interfaceId: 'psp-0' }, {})],
    ['on a cart without payments', { payments: [] }],
    [
      'marked refund due',
      paymentInfo({
        interfaceId: 'psp-1',
        transactions: [charged, refundDue('psp-1')],
      }),
    ],
  ] as const) {
    it(`refuses for good, and orders nothing, a payment ${label}`, async () => {
      const { service, paymentPost, post } = createService({
        cart: async () => ({ ...rawCart, paymentInfo: info }),
      })

      await assert.rejects(
        service.createOrder('cart-1', paid),
        UnprocessableEntityException
      )
      assert.equal(paymentPost.mock.callCount(), 0)
      assert.equal(post.mock.callCount(), 0)
    })
  }

  it('reports a payment changed since it was read as a conflict, and orders nothing', async () => {
    const { service, post } = createService({
      payment: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(service.createOrder('cart-1', paid), ConflictException)
    assert.equal(post.mock.callCount(), 0)
  })

  for (const [label, cart] of [
    [
      'total',
      { ...rawCart, totalPrice: { ...money(2500), fractionDigits: 2 } },
    ],
    [
      'currency',
      { ...rawCart, totalPrice: { ...money(2000, 'USD'), fractionDigits: 2 } },
    ],
  ] as const) {
    it(`orders nothing when the cart ${label} is not what was paid`, async () => {
      const { service, post } = createService({ cart: async () => cart })

      assert.equal(await service.createOrder('cart-1', paid), null)
      assert.equal(post.mock.callCount(), 0)
    })
  }

  it('reports a cart changed or already ordered since the check as a conflict', async () => {
    const { service } = createService({
      order: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(service.createOrder('cart-1', paid), ConflictException)
  })

  it('reports a cart already ordered as a conflict, and posts nothing', async () => {
    const { service, post } = createService({
      cart: async () => ({ ...rawCart, cartState: 'Ordered' }),
    })

    await assert.rejects(service.createOrder('cart-1', paid), ConflictException)
    assert.equal(post.mock.callCount(), 0)
  })

  for (const status of [400, 422]) {
    it(`reports a ${status} refusal as the neutral refusal`, async () => {
      const { service } = createService({
        order: async () => {
          throw httpError(status)
        },
      })

      await assert.rejects(
        service.createOrder('cart-1', paid),
        (error) =>
          error instanceof UnprocessableEntityException &&
          linesOf(error) === undefined
      )
    })
  }

  /** The body of the refusal of an order, by what commercetools has: the cart, or the answer to the order. */
  const refusedWith = async (doubles: Parameters<typeof createService>[0]) => {
    const { service } = createService(doubles)
    const error = await service
      .createOrder('cart-1', paid)
      .catch((caught: unknown) => caught)
    assert.ok(error instanceof HttpException)
    return { status: error.getStatus(), body: error.getResponse() }
  }

  for (const [code, reason] of [
    ['MatchingPriceNotFound', 'missingPrice'],
    ['MissingTaxRateForCountry', 'missingTaxRate'],
    ['PriceChanged', 'cartChanged'],
    ['InvalidOperation', undefined],
  ] as const) {
    it(`names ${reason ?? 'no reason'} for a refusal with ${code}, still refused for good`, async () => {
      const { status, body } = await refusedWith({
        order: async () => {
          throw Object.assign(httpError(400), { body: { errors: [{ code }] } })
        },
      })

      assert.equal(status, 422)
      assert.equal(OrderRefusalSchema.safeParse(body).data?.reason, reason)
    })
  }

  it('tells a cart already ordered from one changed since it was read, both a conflict', async () => {
    const ordered = await refusedWith({
      cart: async () => ({ ...rawCart, cartState: 'Ordered' }),
    })
    const changed = await refusedWith({
      order: async () => {
        throw httpError(409)
      },
    })

    assert.deepEqual([ordered.status, changed.status], [409, 409])
    assert.deepEqual(OrderRefusalSchema.safeParse(ordered.body).data, {
      reason: 'alreadyOrdered',
    })
    assert.equal(OrderRefusalSchema.safeParse(changed.body).data, undefined)
  })

  for (const [label, attempt, expected] of [
    [
      'answers the reason kept with the mark, before the total',
      { paymentStatus: { interfaceText: 'missingTaxRate' } },
      'missingTaxRate',
    ],
    [
      "answers no reason for another writer's status text",
      { paymentStatus: { interfaceText: 'Refund requested' } },
      undefined,
    ],
  ] as const) {
    it(`${label}, for an attempt marked refund due`, async () => {
      const info = paymentInfo({
        interfaceId: 'psp-1',
        transactions: [charged, refundDue('psp-1')],
        ...attempt,
      })
      const total = { ...money(expected ? 2500 : 2000), fractionDigits: 2 }
      const { status, body } = await refusedWith({
        cart: async () => ({
          ...rawCart,
          totalPrice: total,
          paymentInfo: info,
        }),
      })

      assert.equal(status, 422)
      const { reason } = body as { reason?: string }
      assert.equal(reason, expected)
    })
  }

  describe('refused for stock', () => {
    const line = (id: string, sku: string, supplyChannel?: string) => ({
      id,
      productId: 'product-1',
      quantity: 3,
      variant: { id: 1, sku },
      ...(supplyChannel && { supplyChannel: { id: supplyChannel } }),
    })
    const stockCart = {
      ...rawCart,
      lineItems: [
        line('line-1', 'sku-1'),
        line('line-2', 'sku-2', 'channel-1'),
        line('line-3', 'sku-3'),
        line('line-4', 'sku-4'),
      ],
    }
    const outOfStock = (lineItems: string[], skus: string[]) =>
      Object.assign(httpError(400), {
        body: {
          statusCode: 400,
          message: 'Some line items are out of stock.',
          errors: [
            {
              code: 'OutOfStock',
              message: 'Some line items are out of stock.',
              lineItems,
              skus,
            },
          ],
        },
      })
    const entry = (
      sku: string,
      availableQuantity: number,
      supplyChannel?: string
    ) => ({
      sku,
      availableQuantity,
      ...(supplyChannel && {
        supplyChannel: { typeId: 'channel', id: supplyChannel },
      }),
    })

    it('names each short line with its stock now, read by SKU and supply channel, and orders nothing', async () => {
      const { service, inventoryGet } = createService({
        cart: async () => stockCart,
        order: async () => {
          throw outOfStock(
            ['line-1', 'line-2', 'line-3', 'line-4'],
            ['sku-1', 'sku-2', 'sku-3', 'sku-4']
          )
        },
        inventory: async () => [
          entry('sku-1', 2),
          entry('sku-1', 40, 'channel-9'),
          entry('sku-2', 1, 'channel-1'),
          entry('sku-2', 30),
          entry('sku-3', 250),
        ],
      })

      const error = await service
        .createOrder('cart-1', paid)
        .catch((caught: unknown) => caught)

      // Still the refusal for good the BFF refunds
      assert.ok(error instanceof UnprocessableEntityException)
      assert.equal(error.getStatus(), 422)
      assert.deepEqual(linesOf(error), [
        { lineItemId: 'line-1', availableQuantity: 2 },
        { lineItemId: 'line-2', availableQuantity: 1 },
        // Capped as the cart's maxQuantity is
        { lineItemId: 'line-3', availableQuantity: 99 },
        // No inventory entry
        { lineItemId: 'line-4', availableQuantity: 0 },
      ])
      assert.partialDeepStrictEqual(error.getResponse(), {
        reason: 'outOfStock',
        details: { lines: linesOf(error) },
      })
      const { queryArgs } = onlyArgument(inventoryGet) as {
        queryArgs: { where: string }
      }
      assert.equal(
        queryArgs.where,
        'sku in ("sku-1", "sku-2", "sku-3", "sku-4")'
      )
    })

    it('names only the lines commercetools refused', async () => {
      const { service } = createService({
        cart: async () => stockCart,
        order: async () => {
          throw outOfStock(['line-2'], ['sku-2'])
        },
        inventory: async () => [entry('sku-2', 0, 'channel-1')],
      })

      const error = await service
        .createOrder('cart-1', paid)
        .catch((caught: unknown) => caught)

      assert.deepEqual(linesOf(error), [
        { lineItemId: 'line-2', availableQuantity: 0 },
      ])
    })

    it('falls back to the neutral refusal when the stock cannot be read', async () => {
      const { service } = createService({
        cart: async () => stockCart,
        order: async () => {
          throw outOfStock(['line-1'], ['sku-1'])
        },
        inventory: async () => {
          throw httpError(503)
        },
      })

      await assert.rejects(
        service.createOrder('cart-1', paid),
        (error) =>
          error instanceof UnprocessableEntityException &&
          linesOf(error) === undefined
      )
    })
  })

  for (const [status, label] of [
    [503, 'a server error'],
    [0, 'no answer'],
    [429, 'rate limited'],
    [401, 'an expired token'],
    [403, 'a missing scope'],
  ] as const) {
    it(`lets ${status} (${label}) through as it is, so it can be retried`, async () => {
      const outage = httpError(status)
      const { service } = createService({
        order: async () => {
          throw outage
        },
      })

      await assert.rejects(
        service.createOrder('cart-1', paid),
        (error) => error === outage
      )
    })
  }

  it('reports a cart that does not exist as not found', async () => {
    const { service, post } = createService({
      cart: async () => {
        throw httpError(404)
      },
    })

    await assert.rejects(service.createOrder('cart-1', paid), NotFoundException)
    assert.equal(post.mock.callCount(), 0)
  })
})

describe('commercetools PaidOrderService.markRefundDue', () => {
  it('marks its attempt refund due: a Refund of the amount paid, not yet accepted by the payment service', async () => {
    const { service, paymentPost, paymentWithId } = createService({
      // Ordered by the other payment
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(
          { interfaceId: 'psp-0', transactions: [charged] },
          { interfaceId: 'psp-1', transactions: [charged] }
        ),
      }),
      cart: async () => ({
        ...rawCart,
        cartState: 'Ordered',
        paymentInfo: paymentInfo(
          { interfaceId: 'psp-0', transactions: [charged] },
          { interfaceId: 'psp-1', transactions: [charged] }
        ),
      }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-2' }))
    assert.deepEqual(onlyArgument(paymentPost), {
      body: {
        version: 3,
        actions: [
          {
            action: 'addTransaction',
            transaction: {
              type: 'Refund',
              amount: money(2000),
              state: 'Initial',
              interactionId: 'psp-1',
            },
          },
        ],
      },
    })
  })

  for (const [status, taken, release] of [
    ['paid', 'Charge', 'Refund'],
    ['authorized', 'Authorization', 'CancelAuthorization'],
  ] as const) {
    it(`records a ${status} attempt that never paid for an order (its amount was not the cart total), and marks it: ${taken}, then ${release}`, async () => {
      const { service, paymentPost, paymentWithId } = createService()

      await service.markRefundDue('cart-1', { ...paid, status })

      assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-1' }))
      const transaction = { amount: money(2000), interactionId: 'psp-1' }
      assert.deepEqual(onlyArgument(paymentPost), {
        body: {
          version: 3,
          actions: [
            {
              action: 'addTransaction',
              transaction: { ...transaction, type: taken, state: 'Success' },
            },
            {
              action: 'addTransaction',
              transaction: { ...transaction, type: release, state: 'Initial' },
            },
          ],
        },
      })
    })
  }

  it('stores the reason to keep in the request that marks it, as the status text', async () => {
    const { service, paymentPost } = createService()

    await service.markRefundDue('cart-1', { ...paid, refused: 'missingPrice' })

    const { body } = onlyArgument(paymentPost) as {
      body: { actions: { action: string }[] }
    }
    assert.deepEqual(
      body.actions.map(({ action }) => action),
      ['addTransaction', 'addTransaction', 'setStatusInterfaceText']
    )
    assert.deepEqual(body.actions[2], {
      action: 'setStatusInterfaceText',
      interfaceText: 'missingPrice',
    })
  })

  it('marks the payment itself when its cart is gone (commercetools deletes idle carts, a Payment stays)', async () => {
    const { service, paymentsGet, paymentWithId, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
      payments: async () => [
        { id: 'ct-pay-9', version: 4, interfaceId: 'psp-1' },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    assert.partialDeepStrictEqual(onlyArgument(paymentsGet), {
      queryArgs: { where: 'interfaceId="psp-1"' },
    })
    assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-9' }))
    const { body } = onlyArgument(paymentPost) as {
      body: { actions: unknown[] }
    }
    assert.equal(body.actions.length, 2)
    assert.partialDeepStrictEqual(body, {
      version: 4,
      actions: [
        { transaction: { type: 'Charge' } },
        {
          transaction: {
            type: 'Refund',
            state: 'Initial',
            interactionId: 'psp-1',
          },
        },
      ],
    })
  })

  it('marks the payment itself when its cart no longer lists it (a method change raced its start)', async () => {
    const { service, paymentWithId, paymentPost } = createService({
      cart: async () => ({ ...rawCart, paymentInfo: paymentInfo({}) }),
      payments: async () => [
        { id: 'ct-pay-9', version: 4, interfaceId: 'psp-1' },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-9' }))
    const { body } = onlyArgument(paymentPost) as {
      body: { actions: unknown[] }
    }
    assert.equal(body.actions.length, 2)
    assert.partialDeepStrictEqual(body, {
      version: 4,
      actions: [
        { transaction: { type: 'Charge' } },
        { transaction: { type: 'Refund', interactionId: 'psp-1' } },
      ],
    })
  })

  it('leaves a payment found by itself alone when it is already marked', async () => {
    const { service, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
      payments: async () => [
        {
          id: 'ct-pay-9',
          version: 4,
          interfaceId: 'psp-1',
          transactions: [charged, refundDue('psp-1')],
        },
      ],
    })

    await service.markRefundDue('cart-1', paid)

    assert.equal(paymentPost.mock.callCount(), 0)
  })

  it('marks nothing when neither the cart nor a payment of that id is there', async () => {
    const { service, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
    })

    assert.equal(await service.markRefundDue('cart-1', paid), undefined)
    assert.equal(paymentPost.mock.callCount(), 0)
  })

  for (const [label, info] of [
    [
      'an attempt already marked',
      paymentInfo({
        interfaceId: 'psp-1',
        transactions: [charged, refundDue('psp-1')],
      }),
    ],
    [
      'a payment never started on the cart',
      paymentInfo({ interfaceId: 'psp-0' }),
    ],
  ] as const) {
    it(`leaves ${label} alone`, async () => {
      const { service, paymentPost } = createService({
        cart: async () => ({ ...rawCart, paymentInfo: info }),
      })

      await service.markRefundDue('cart-1', paid)

      assert.equal(paymentPost.mock.callCount(), 0)
    })
  }

  it('reports a payment changed since it was read as a conflict', async () => {
    const { service } = createService({
      payment: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(
      service.markRefundDue('cart-1', paid),
      ConflictException
    )
  })
})

describe('commercetools PaidOrderService.markRefunded', () => {
  const markedCart = (mark: object) => ({
    ...rawCart,
    paymentInfo: paymentInfo({
      interfaceId: 'psp-1',
      transactions: [charged, mark],
    }),
  })

  for (const release of ['Refund', 'CancelAuthorization']) {
    it(`turns the attempt's ${release} mark Success, at the Payment's version`, async () => {
      const { service, paymentPost, paymentWithId } = createService({
        cart: async () => markedCart({ ...refundDue('psp-1'), type: release }),
      })

      await service.markRefunded('cart-1', paid)

      assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-1' }))
      assert.deepEqual(onlyArgument(paymentPost), {
        body: {
          version: 3,
          actions: [
            {
              action: 'changeTransactionState',
              transactionId: 'tx-2',
              state: 'Success',
            },
          ],
        },
      })
    })
  }

  it('records the payment itself when its cart is gone', async () => {
    const { service, paymentWithId, paymentPost } = createService({
      cart: async () => {
        throw httpError(404)
      },
      payments: async () => [
        {
          id: 'ct-pay-9',
          version: 4,
          interfaceId: 'psp-1',
          transactions: [charged, refundDue('psp-1')],
        },
      ],
    })

    await service.markRefunded('cart-1', paid)

    assert.ok(calledWith(paymentWithId, { ID: 'ct-pay-9' }))
    assert.partialDeepStrictEqual(onlyArgument(paymentPost), {
      body: { version: 4, actions: [{ transactionId: 'tx-2' }] },
    })
  })

  for (const [label, cart] of [
    [
      'a mark already Success',
      markedCart({ ...refundDue('psp-1'), state: 'Success' }),
    ],
    [
      'an attempt not marked refund due',
      {
        ...rawCart,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [charged],
        }),
      },
    ],
    [
      'a Refund for another provider id (a return of goods)',
      markedCart(refundDue('psp-0')),
    ],
    [
      'a payment never started on the cart',
      { ...rawCart, paymentInfo: paymentInfo({ interfaceId: 'psp-0' }) },
    ],
  ] as const) {
    it(`leaves ${label} alone`, async () => {
      const { service, paymentPost } = createService({ cart: async () => cart })

      await service.markRefunded('cart-1', paid)

      assert.equal(paymentPost.mock.callCount(), 0)
    })
  }

  it('reports a payment changed since it was read as a conflict', async () => {
    const { service } = createService({
      cart: async () => markedCart(refundDue('psp-1')),
      payment: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(
      service.markRefunded('cart-1', paid),
      ConflictException
    )
  })
})

describe('commercetools PaidOrderService.markRefundDue and an order being created', () => {
  const started = { interfaceId: 'psp-1' }
  const active = (version: number, ...attempts: object[]) => ({
    ...rawCart,
    version,
    cartState: 'Active',
    paymentInfo: paymentInfo(...(attempts.length > 0 ? attempts : [started])),
  })
  const ordered = (...attempts: object[]) => ({
    ...rawCart,
    version: 9,
    cartState: 'Ordered',
    paymentInfo: paymentInfo(...attempts),
  })
  const marked = {
    interfaceId: 'psp-1',
    transactions: [charged, refundDue('psp-1')],
  }
  /** Answers the reads in turn, the last one from then on */
  const reads =
    (...answers: object[]) =>
    async () =>
      answers.length > 1 ? answers.shift() : answers[0]

  it('marks, then closes an active cart to orders read before: recalculate at the version read', async () => {
    const { service, cartPost, writes } = createService({
      cart: async () => active(7),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['payment', 'cart'])
    assert.deepEqual(onlyArgument(cartPost), {
      body: { version: 7, actions: [{ action: 'recalculate' }] },
    })
  })

  it('closes an active cart again for an attempt already marked, without marking it twice', async () => {
    const { service, writes } = createService({
      cart: async () => active(7, marked),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['cart'])
  })

  it('leaves an attempt recorded paid alone once its cart is ordered: it paid that order', async () => {
    const { service, writes } = createService({
      cart: async () =>
        ordered({ interfaceId: 'psp-1', transactions: [charged] }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, [])
  })

  for (const status of [409, 400]) {
    it(`withdraws the mark it just added when the cart was ordered meanwhile (${status}): that order is this payment's`, async () => {
      const { service, paymentPost, writes } = createService({
        cart: reads(active(7), ordered(marked)),
        order: async () => ({ ...rawOrder, paymentInfo: paymentInfo(marked) }),
        cartUpdate: async () => {
          throw httpError(status)
        },
      })

      await service.markRefundDue('cart-1', paid)

      assert.deepEqual(writes, ['payment', 'cart', 'payment'])
      assert.deepEqual(paymentPost.mock.calls[1]?.arguments[0], {
        body: {
          version: 3,
          actions: [
            {
              action: 'changeTransactionState',
              transactionId: 'tx-2',
              state: 'Failure',
            },
          ],
        },
      })
    })
  }

  it('keeps the mark it just added when another payment ordered the cart meanwhile', async () => {
    const other = { interfaceId: 'psp-0', transactions: [charged] }
    const { service, writes } = createService({
      cart: reads(active(7, other, started), ordered(other, marked)),
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(other, marked),
      }),
      cartUpdate: async () => {
        throw httpError(409)
      },
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['payment', 'cart'])
  })

  it('closes the cart at its new version when it changed but is still active', async () => {
    let tries = 0
    const { service, cartPost, writes } = createService({
      cart: reads(active(7), active(8)),
      cartUpdate: async () => {
        if (tries++ === 0) {
          throw httpError(409)
        }
        return {}
      },
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['payment', 'cart', 'cart'])
    assert.partialDeepStrictEqual(cartPost.mock.calls[1]?.arguments[0], {
      body: { version: 8 },
    })
  })

  it("keeps a mark from before when the cart is ordered meanwhile: that order is another payment's", async () => {
    const other = { interfaceId: 'psp-0', transactions: [charged] }
    const { service, writes } = createService({
      cart: reads(active(7, other, marked), ordered(other, marked)),
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(other, marked),
      }),
      cartUpdate: async () => {
        throw httpError(409)
      },
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['cart'])
  })

  it("withdraws a mark from before when the cart is ordered meanwhile and its order names no payment: that order is this payment's", async () => {
    const { service, writes } = createService({
      cart: reads(active(7, marked), ordered(marked)),
      order: async () => ({ ...rawOrder, paymentInfo: paymentInfo(marked) }),
      cartUpdate: async () => {
        throw httpError(409)
      },
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['cart', 'payment'])
  })

  it("withdraws a mark from before, still Initial, on a cart ordered since whose order names no payment: that order is this payment's", async () => {
    const { service, paymentPost, writes } = createService({
      cart: async () => ordered(marked),
      order: async () => ({ ...rawOrder, paymentInfo: paymentInfo(marked) }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['payment'])
    assert.partialDeepStrictEqual(onlyArgument(paymentPost), {
      body: {
        actions: [
          {
            action: 'changeTransactionState',
            transactionId: 'tx-2',
            state: 'Failure',
          },
        ],
      },
    })
  })

  it('keeps a mark from before on a cart ordered since by another payment', async () => {
    const other = { interfaceId: 'psp-0', transactions: [charged] }
    const { service, writes } = createService({
      cart: async () => ordered(other, marked),
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo(other, marked),
      }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, [])
  })

  it('keeps a mark given back already on a cart ordered since', async () => {
    const givenBack = {
      interfaceId: 'psp-1',
      transactions: [charged, { ...refundDue('psp-1'), state: 'Success' }],
    }
    const { service, writes } = createService({
      cart: async () => ordered(givenBack),
      order: async () => ({ ...rawOrder, paymentInfo: paymentInfo(givenBack) }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, [])
  })

  it('leaves an active cart alone for an attempt already given back: its recalculation would only change the cart', async () => {
    const { service, writes } = createService({
      cart: async () =>
        active(7, {
          interfaceId: 'psp-1',
          transactions: [charged, { ...refundDue('psp-1'), state: 'Success' }],
        }),
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, [])
  })

  it('leaves an active cart that keeps refusing its recalculation (400) as it is after three tries, so the payment can be given back', async () => {
    const { service, writes } = createService({
      cart: async () => active(7),
      cartUpdate: async () => {
        throw httpError(400)
      },
    })

    await service.markRefundDue('cart-1', paid)

    assert.deepEqual(writes, ['payment', 'cart', 'cart', 'cart'])
  })

  it('gives up after three changed carts, as a conflict', async () => {
    const { service } = createService({
      cart: async () => active(7),
      cartUpdate: async () => {
        throw httpError(409)
      },
    })

    await assert.rejects(
      service.markRefundDue('cart-1', paid),
      ConflictException
    )
  })

  it('reads a withdrawn mark as paid: the order names that payment', async () => {
    const withdrawn = { ...refundDue('psp-1'), state: 'Failure' }
    const { service } = createService({
      order: async () => ({
        ...rawOrder,
        paymentInfo: paymentInfo({
          interfaceId: 'psp-1',
          transactions: [charged, withdrawn],
        }),
      }),
    })

    assert.equal((await service.findOrder('cart-1'))?.paymentId, 'psp-1')
  })

  it('records nothing given back for a withdrawn mark', async () => {
    const { service, paymentPost } = createService({
      cart: async () =>
        ordered({
          interfaceId: 'psp-1',
          transactions: [charged, { ...refundDue('psp-1'), state: 'Failure' }],
        }),
    })

    await service.markRefunded('cart-1', paid)

    assert.equal(paymentPost.mock.callCount(), 0)
  })
})

import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { CartPaymentService } from '../services/cart-payment.service'

const money = (centAmount: number) => ({ centAmount, currencyCode: 'EUR' })

type Transaction = { type: string; state: string }

function cart(payment?: {
  method: string
  amountPlanned?: number
  transactions?: Transaction[]
}) {
  return {
    id: 'cart-1',
    version: 7,
    totalPrice: money(2000),
    lineItems: [],
    paymentInfo: payment && {
      payments: [
        {
          typeId: 'payment',
          id: 'pay-1',
          obj: {
            version: 3,
            paymentMethodInfo: {
              method: payment.method,
              paymentInterface: 'psp',
            },
            amountPlanned: money(payment.amountPlanned ?? 2000),
            transactions: payment.transactions?.map((t, i) => ({
              id: `tx-${i}`,
              amount: money(2000),
              ...t,
            })),
          },
        },
      ],
    },
  }
}

function createService(
  body: unknown,
  updatePayment = mock.fn<(id: string, request: unknown) => Promise<unknown>>(
    async () => undefined
  )
) {
  const createPayment = mock.fn<(request: unknown) => Promise<unknown>>(
    async () => ({ body: { id: 'pay-2' } })
  )
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: async () => ({ body }) }) }),
      }),
      payments: () => ({
        post: (request: unknown) => ({ execute: () => createPayment(request) }),
        withId: ({ ID }: { ID: string }) => ({
          post: (request: unknown) => ({
            execute: () => updatePayment(ID, request),
          }),
        }),
      }),
    }),
  }
  const cartService = {
    updateCartWithActions: mock.fn<
      (id: string, actions: unknown) => Promise<unknown>
    >(async () => ({})),
  }
  const service = new CartPaymentService(
    { getClient: async () => client } as never,
    cartService as never,
    { getCurrentLanguage: () => 'en-US' } as never,
    {} as never
  )
  return { service, cartService, createPayment, updatePayment }
}

const request = {
  paymentMethodId: 'invoice',
  provider: 'psp',
  paymentMethodName: 'Invoice',
}

describe('CommercetoolsCartPaymentService setPaymentMethod', () => {
  it('keeps a charged payment when the same method is chosen again', async () => {
    const { service, cartService, createPayment } = createService(
      cart({
        method: 'invoice',
        transactions: [{ type: 'Charge', state: 'Success' }],
      })
    )

    const result = await service.setPaymentMethod('cart-1', request)

    assert.partialDeepStrictEqual(result.paymentInfo, {
      method: 'invoice',
      status: 'paid',
    })
    assert.equal(createPayment.mock.callCount(), 0)
    assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
  })

  it('refuses to replace a payment that already went through', async () => {
    const { service, cartService } = createService(
      cart({
        method: 'card',
        transactions: [{ type: 'Authorization', state: 'Success' }],
      })
    )

    await assert.rejects(
      service.setPaymentMethod('cart-1', request),
      (error: { status: unknown; message: string }) => {
        assert.equal(error.status, 409)
        assert.ok(
          error.message.includes(
            'payment has already been successfully processed'
          )
        )
        return true
      }
    )
    assert.equal(cartService.updateCartWithActions.mock.callCount(), 0)
  })

  it('reuses an open payment with the same method', async () => {
    const { service, createPayment } = createService(
      cart({ method: 'invoice' })
    )

    await service.setPaymentMethod('cart-1', request)

    assert.equal(createPayment.mock.callCount(), 0)
  })

  it('replaces an open payment of another method', async () => {
    const { service, cartService } = createService(cart({ method: 'card' }))

    await service.setPaymentMethod('cart-1', request)

    assert.ok(
      calledWith(cartService.updateCartWithActions, 'cart-1', [
        {
          action: 'removePayment',
          payment: { typeId: 'payment', id: 'pay-1' },
        },
        { action: 'addPayment', payment: { typeId: 'payment', id: 'pay-2' } },
      ])
    )
  })
})

describe('CommercetoolsCartPaymentService verifyAndUpdatePaymentAmounts', () => {
  it('moves an open payment to the cart total, at the payment’s own version', async () => {
    const { service, updatePayment } = createService(
      cart({ method: 'invoice', amountPlanned: 1500 })
    )

    await service.verifyAndUpdatePaymentAmounts('cart-1')

    assert.ok(
      calledWith(updatePayment, 'pay-1', {
        body: {
          version: 3,
          actions: [{ action: 'changeAmountPlanned', amount: money(2000) }],
        },
      })
    )
  })

  it('passes a platform failure on as the platform threw it', async () => {
    const platformError = Object.assign(new Error('down'), { statusCode: 503 })
    const { service } = createService(
      cart({ method: 'invoice', amountPlanned: 1500 }),
      mock.fn(async (): Promise<unknown> => {
        throw platformError
      })
    )

    await assert.rejects(
      service.verifyAndUpdatePaymentAmounts('cart-1'),
      (error) => {
        assert.equal(error, platformError)
        return true
      }
    )
  })

  it('refuses to move a payment that already went through: the cart changed after it', async () => {
    const { service, updatePayment } = createService(
      cart({
        method: 'invoice',
        amountPlanned: 1500,
        transactions: [{ type: 'Authorization', state: 'Success' }],
      })
    )

    await assert.rejects(service.verifyAndUpdatePaymentAmounts('cart-1'), {
      status: 409,
    })
    assert.equal(updatePayment.mock.callCount(), 0)
  })

  it('leaves a payment that matches the cart total alone', async () => {
    const { service, updatePayment } = createService(
      cart({ method: 'invoice' })
    )

    await service.verifyAndUpdatePaymentAmounts('cart-1')

    assert.equal(updatePayment.mock.callCount(), 0)
  })
})

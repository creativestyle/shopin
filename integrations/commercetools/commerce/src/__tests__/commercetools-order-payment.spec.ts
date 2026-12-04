import { ConflictException } from '@nestjs/common'
import { CartPaymentService } from '..'

type Money = { centAmount: number; currencyCode: string }
type Transaction = { type: string; state: string; amount: Money }

const EUR = (centAmount: number): Money => ({ centAmount, currencyCode: 'EUR' })

const succeeded = (amount: number, type = 'Authorization'): Transaction => ({
  type,
  state: 'Success',
  amount: EUR(amount),
})

/** A platform cart with its payment expanded, as `getCartWithPayment` reads it. */
function rawCart({
  total = 1000,
  planned = total,
  provider = 'mocked',
  paymentId = 'payment-1',
  transactions = [],
  withPayment = true,
}: {
  total?: number
  planned?: number
  provider?: string
  paymentId?: string
  transactions?: Transaction[]
  withPayment?: boolean
} = {}) {
  return {
    id: 'cart-1',
    version: 7,
    totalPrice: EUR(total),
    lineItems: [],
    paymentInfo: withPayment
      ? {
          payments: [
            {
              typeId: 'payment',
              id: paymentId,
              obj: {
                version: 3,
                paymentMethodInfo: {
                  method: 'invoice',
                  paymentInterface: provider,
                },
                amountPlanned: EUR(planned),
                transactions: transactions.map((t, i) => ({
                  id: `t-${i}`,
                  ...t,
                })),
              },
            },
          ],
        }
      : undefined,
  }
}

/** Each cart read answers the next body; the last one repeats. */
function createService(...bodies: unknown[]) {
  const readCart = jest.fn()
  for (const body of bodies) {
    readCart.mockResolvedValueOnce({ body })
  }
  readCart.mockResolvedValue({ body: bodies.at(-1) })
  const createPayment = jest
    .fn()
    .mockResolvedValue({ body: { id: 'payment-2' } })
  const changeAmountPlanned = jest.fn().mockResolvedValue({})
  const client = {
    me: () => ({
      carts: () => ({
        withId: () => ({ get: () => ({ execute: readCart }) }),
      }),
      payments: () => ({
        post: (request: unknown) => ({ execute: () => createPayment(request) }),
        withId: () => ({
          post: (request: unknown) => ({
            execute: () => changeAmountPlanned(request),
          }),
        }),
      }),
    }),
  }
  const cartService = { updateCartWithActions: jest.fn().mockResolvedValue({}) }
  const service = new CartPaymentService(
    { getClient: async () => client } as never,
    cartService as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return {
    service,
    cartService,
    createPayment,
    changeAmountPlanned,
  }
}

describe('CommercetoolsCartPaymentService.verifyAndUpdatePaymentAmounts', () => {
  it('replaces a demo authorization that no longer covers the cart', async () => {
    const { service, cartService, createPayment } = createService(
      rawCart({ total: 1500, planned: 1000, transactions: [succeeded(1000)] })
    )

    await service.verifyAndUpdatePaymentAmounts('cart-1')

    expect(createPayment).toHaveBeenCalledWith({
      body: expect.objectContaining({ amountPlanned: EUR(1500) }),
    })
    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      {
        action: 'removePayment',
        payment: { typeId: 'payment', id: 'payment-1' },
      },
      { action: 'addPayment', payment: { typeId: 'payment', id: 'payment-2' } },
    ])
  })

  it.each([
    [
      'a charged payment',
      rawCart({
        total: 1500,
        planned: 1000,
        transactions: [succeeded(1000, 'Charge')],
      }),
    ],
    [
      "another provider's authorization",
      rawCart({
        total: 1500,
        planned: 1000,
        provider: 'mollie',
        transactions: [succeeded(1000)],
      }),
    ],
  ])('keeps %s that no longer matches the cart', async (_, body) => {
    const { service, createPayment } = createService(body)

    await expect(
      service.verifyAndUpdatePaymentAmounts('cart-1')
    ).rejects.toThrow('cannot be updated')
    expect(createPayment).not.toHaveBeenCalled()
  })
})

describe('CommercetoolsCartPaymentService.setPaymentMethod on a processed payment', () => {
  const prepayment = {
    paymentMethodId: 'bank-transfer',
    provider: 'mocked',
    paymentMethodName: 'Prepayment',
  }

  it('replaces a demo authorization with the newly chosen method', async () => {
    const { service, cartService } = createService(
      rawCart({ transactions: [succeeded(1000)] })
    )

    await service.setPaymentMethod('cart-1', prepayment)

    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      {
        action: 'removePayment',
        payment: { typeId: 'payment', id: 'payment-1' },
      },
      { action: 'addPayment', payment: { typeId: 'payment', id: 'payment-2' } },
    ])
  })

  it.each([
    [
      'a charged demo payment',
      rawCart({ transactions: [succeeded(1000, 'Charge')] }),
    ],
    [
      "another provider's authorization",
      rawCart({ provider: 'mollie', transactions: [succeeded(1000)] }),
    ],
  ])('refuses to replace %s with 409', async (_, body) => {
    const { service, createPayment } = createService(body)

    await expect(
      service.setPaymentMethod('cart-1', prepayment)
    ).rejects.toBeInstanceOf(ConflictException)
    expect(createPayment).not.toHaveBeenCalled()
  })
})

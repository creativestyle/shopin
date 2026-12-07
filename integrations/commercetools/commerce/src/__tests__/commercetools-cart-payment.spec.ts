import { CartPaymentService } from '../services/cart-payment.service'

const money = (centAmount: number) => ({ centAmount, currencyCode: 'EUR' })

type Transaction = { type: string; state: string }

function cart(payment?: {
  method: string
  amountPlanned?: number
  transactions?: Transaction[]
  interfaceId?: string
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
            interfaceId: payment.interfaceId,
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

function createService(body: unknown, updatePayment = jest.fn()) {
  const createPayment = jest.fn().mockResolvedValue({ body: { id: 'pay-2' } })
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
  const cartService = { updateCartWithActions: jest.fn().mockResolvedValue({}) }
  const service = new CartPaymentService(
    { getClient: async () => client } as never,
    cartService as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
  return { service, cartService, createPayment, updatePayment }
}

/** A payment recorded for a provider payment whose order then failed: that payment is being refunded. */
const spent = (method: string) => ({
  method,
  interfaceId: 'psp-a',
  transactions: [{ type: 'Charge', state: 'Success' }],
})
const replaced = [
  { action: 'removePayment', payment: { typeId: 'payment', id: 'pay-1' } },
  { action: 'addPayment', payment: { typeId: 'payment', id: 'pay-2' } },
]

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

    expect(result.paymentInfo).toMatchObject({
      method: 'invoice',
      status: 'paid',
    })
    expect(createPayment).not.toHaveBeenCalled()
    expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
  })

  it('refuses to replace a payment that already went through', async () => {
    const { service, cartService } = createService(
      cart({
        method: 'card',
        transactions: [{ type: 'Authorization', state: 'Success' }],
      })
    )

    await expect(
      service.setPaymentMethod('cart-1', request)
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining(
        'payment has already been successfully processed'
      ),
    })
    expect(cartService.updateCartWithActions).not.toHaveBeenCalled()
  })

  it('reuses an open payment with the same method', async () => {
    const { service, createPayment } = createService(
      cart({ method: 'invoice' })
    )

    await service.setPaymentMethod('cart-1', request)

    expect(createPayment).not.toHaveBeenCalled()
  })

  it.each(['invoice', 'card'])(
    'replaces a spent payment (recorded, its order failed and refunded) when %s is chosen',
    async (method) => {
      const { service, cartService } = createService(cart(spent(method)))

      await service.setPaymentMethod('cart-1', request)

      expect(cartService.updateCartWithActions).toHaveBeenCalledWith(
        'cart-1',
        replaced
      )
    }
  )

  it('replaces an open payment of another method', async () => {
    const { service, cartService } = createService(cart({ method: 'card' }))

    await service.setPaymentMethod('cart-1', request)

    expect(cartService.updateCartWithActions).toHaveBeenCalledWith('cart-1', [
      { action: 'removePayment', payment: { typeId: 'payment', id: 'pay-1' } },
      { action: 'addPayment', payment: { typeId: 'payment', id: 'pay-2' } },
    ])
  })
})

describe('CommercetoolsCartPaymentService verifyAndUpdatePaymentAmounts', () => {
  it.each([2000, 1500])(
    'replaces a spent payment of %i with a fresh one at the cart total, so the next payment can be recorded',
    async (amountPlanned) => {
      const { service, cartService, createPayment, updatePayment } =
        createService(cart({ ...spent('invoice'), amountPlanned }))

      await service.verifyAndUpdatePaymentAmounts('cart-1')

      expect(createPayment).toHaveBeenCalledWith({
        body: expect.objectContaining({
          amountPlanned: money(2000),
          paymentMethodInfo: expect.objectContaining({
            method: 'invoice',
            paymentInterface: 'psp',
          }),
        }),
      })
      expect(cartService.updateCartWithActions).toHaveBeenCalledWith(
        'cart-1',
        replaced
      )
      expect(updatePayment).not.toHaveBeenCalled()
    }
  )

  it('moves an open payment to the cart total, at the payment’s own version', async () => {
    const { service, updatePayment } = createService(
      cart({ method: 'invoice', amountPlanned: 1500 })
    )

    await service.verifyAndUpdatePaymentAmounts('cart-1')

    expect(updatePayment).toHaveBeenCalledWith('pay-1', {
      body: {
        version: 3,
        actions: [{ action: 'changeAmountPlanned', amount: money(2000) }],
      },
    })
  })

  it('passes a platform failure on as the platform threw it', async () => {
    const platformError = Object.assign(new Error('down'), { statusCode: 503 })
    const { service } = createService(
      cart({ method: 'invoice', amountPlanned: 1500 }),
      jest.fn().mockRejectedValue(platformError)
    )

    await expect(service.verifyAndUpdatePaymentAmounts('cart-1')).rejects.toBe(
      platformError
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

    await expect(
      service.verifyAndUpdatePaymentAmounts('cart-1')
    ).rejects.toMatchObject({ status: 409 })
    expect(updatePayment).not.toHaveBeenCalled()
  })

  it('leaves a payment that matches the cart total alone', async () => {
    const { service, updatePayment } = createService(
      cart({ method: 'invoice' })
    )

    await service.verifyAndUpdatePaymentAmounts('cart-1')

    expect(updatePayment).not.toHaveBeenCalled()
  })
})

import { PaymentNotifier } from '../payment-notifier'
import { PaymentService } from '../payment.service'

let confirm: (paymentId: string) => void = () => undefined

jest.mock('../../../shop/shop', () => ({
  SHOP_INTEGRATIONS: {
    all: [
      {
        integration: {
          onPaymentConfirmed: (listener: (paymentId: string) => void) => {
            confirm = listener
          },
        },
      },
    ],
  },
}))

/** The notifier with a psp that confirms in the BFF; what request each settling runs in. */
function createNotifier() {
  const payments = { settle: jest.fn(async () => ({ status: 'paid' })) }
  const moduleRef = {
    registerRequestByContextId: jest.fn(),
    resolve: jest.fn(async () => payments),
  }
  const notifier = new PaymentNotifier(moduleRef as never)
  notifier.onModuleInit()
  const settled = async (paymentId: string) => {
    confirm(paymentId)
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { notifier, moduleRef, payments, settled }
}

describe('PaymentNotifier', () => {
  it('settles a confirmation under the demo selection its payment started with', async () => {
    const { notifier, moduleRef, payments, settled } = createNotifier()
    notifier.remember('pay-1', 'acme_none_mock_mock_acme')

    await settled('pay-1')

    expect(moduleRef.registerRequestByContextId).toHaveBeenCalledWith(
      {
        headers: {
          'x-integrations': 'acme_none_mock_mock_acme',
        },
        cookies: {},
      },
      expect.anything()
    )
    const [, contextId] = moduleRef.registerRequestByContextId.mock.calls[0]!
    expect(moduleRef.resolve).toHaveBeenCalledWith(PaymentService, contextId, {
      strict: false,
    })
    expect(payments.settle).toHaveBeenCalledWith('pay-1')
  })

  it("forgets a settled payment's selection: a later confirmation of it runs on the defaults", async () => {
    const { notifier, moduleRef, settled } = createNotifier()
    notifier.remember('pay-1', 'acme_none_mock_mock_acme')

    await settled('pay-1')
    await settled('pay-1')

    expect(moduleRef.registerRequestByContextId).toHaveBeenLastCalledWith(
      { headers: {}, cookies: {} },
      expect.anything()
    )
  })

  it('forgets only the oldest selection past its cap, and keeps the others', async () => {
    const { notifier, moduleRef, settled } = createNotifier()
    for (let i = 0; i <= PaymentNotifier.MAX_SELECTIONS; i++) {
      notifier.remember(`pay-${i}`, 'acme_none_mock_mock_acme')
    }

    await settled('pay-0')
    await settled('pay-1')
    await settled(`pay-${PaymentNotifier.MAX_SELECTIONS}`)

    expect(
      moduleRef.registerRequestByContextId.mock.calls.map(
        ([request]) => request
      )
    ).toEqual([
      { headers: {}, cookies: {} },
      {
        headers: { 'x-integrations': 'acme_none_mock_mock_acme' },
        cookies: {},
      },
      {
        headers: { 'x-integrations': 'acme_none_mock_mock_acme' },
        cookies: {},
      },
    ])
  })

  it('keeps the selection of a confirmation that failed to settle, for the next one', async () => {
    const { notifier, moduleRef, payments, settled } = createNotifier()
    notifier.remember('pay-1', 'acme_none_mock_mock_acme')
    payments.settle.mockRejectedValueOnce(new Error('down'))

    await settled('pay-1')
    await settled('pay-1')

    expect(moduleRef.registerRequestByContextId).toHaveBeenLastCalledWith(
      {
        headers: { 'x-integrations': 'acme_none_mock_mock_acme' },
        cookies: {},
      },
      expect.anything()
    )
  })

  it.each([
    ['started on the defaults', 'shop'],
    ['not started here', undefined],
  ])('settles a payment %s on the shop defaults', async (_, selection) => {
    const { notifier, moduleRef, settled } = createNotifier()
    if (selection) {
      notifier.remember('pay-1', selection)
    }

    await settled('pay-1')

    expect(moduleRef.registerRequestByContextId).toHaveBeenCalledWith(
      { headers: {}, cookies: {} },
      expect.anything()
    )
  })
})

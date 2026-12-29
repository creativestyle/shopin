import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PaymentService, refundsOf } from '../port'

const amount = { regularPriceInCents: 1990, currency: 'EUR', fractionDigits: 2 }
const payments = new PaymentService(
  { getCurrentLanguage: () => 'en-US' } as never,
  { get: () => undefined } as never
)

async function paidPayment() {
  const { paymentId } = await payments.createPayment({
    cartId: 'cart-1',
    amount,
  })
  await payments.getPaymentResult(paymentId, { result: 'paid' })
  return paymentId
}

describe('the mock psp refunds', () => {
  it('records one refund of the whole payment, however often it is asked, and still reads as paid', async () => {
    const id = await paidPayment()

    for (let call = 0; call < 3; call++) {
      assert.equal(
        await payments.cancelOrRefundPayment({ id, amount, status: 'paid' }),
        'refunded'
      )
    }

    assert.deepEqual(refundsOf(id), [
      { paymentId: id, cartId: 'cart-1', amount, kind: 'refunded' },
    ])
    assert.equal((await payments.getPaymentResult(id)).status, 'paid')
  })

  it('records no refund of a payment it did not give back', async () => {
    assert.deepEqual(refundsOf(await paidPayment()), [])
  })
})

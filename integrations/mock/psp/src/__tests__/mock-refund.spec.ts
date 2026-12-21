import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NotFoundException } from '@nestjs/common'
import { PaymentService } from '../port'
import { MockPspHooksController } from '../port/test-hooks/mock-psp-hooks.controller'

const amount = { regularPriceInCents: 1990, currency: 'EUR', fractionDigits: 2 }
const payments = new PaymentService(
  { getCurrentLanguage: () => 'en-US' } as never,
  { get: () => undefined } as never
)
const hooks = (value?: string) =>
  new MockPspHooksController({ get: () => value } as never)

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

    assert.deepEqual(hooks('true').refunds(id), [
      { paymentId: id, cartId: 'cart-1', amount, kind: 'refunded' },
    ])
    assert.equal((await payments.getPaymentResult(id)).status, 'paid')
  })

  it('serves no refund of a payment it did not give back', async () => {
    assert.deepEqual(hooks('true').refunds(await paidPayment()), [])
  })

  it('are not served unless MOCK_PSP_TEST_HOOKS is exactly true', async () => {
    const id = await paidPayment()
    for (const value of [undefined, '', 'false', '1', 'TRUE']) {
      assert.throws(() => hooks(value).refunds(id), NotFoundException)
    }
  })
})

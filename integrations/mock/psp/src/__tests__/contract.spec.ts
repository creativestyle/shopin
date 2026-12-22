import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { Port } from '@core/integration-kit'
import { paymentContract } from '@core/integration-kit/testing'
import { PaymentService } from '../port'
import { refundRecords, refundsOf } from '../port/payment.service'

type Services = ReturnType<Port<'psp'>['getServices']>

const newServices = (): Services => ({
  paymentService: new PaymentService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { get: () => undefined } as never
  ),
})

function contract(sabotage?: (services: Services) => void) {
  const services = newServices()
  sabotage?.(services)
  return paymentContract({
    services,
    refunds: {
      // The shopper's return from the pretend page with "Pay now"
      pay: async (paymentId) =>
        void (await services.paymentService.getPaymentResult(paymentId, {
          result: 'paid',
        })),
      givenBack: async (paymentId) => refundsOf(paymentId).length,
    },
  })
}

it('holds the payment contract', async () => {
  assert.deepEqual(await contract(), [])
})

// The suite itself: a method that answers a valid shape but does nothing, or the wrong thing, is named
const sabotages: [string, (services: Services) => void, string][] = [
  [
    'records no refund',
    (s) => (s.paymentService.cancelOrRefundPayment = async () => 'refunded'),
    'cancelOrRefundPayment threw: gave nothing back',
  ],
  [
    'refunds on every call',
    (s) => {
      const payments = s.paymentService
      const { cancelOrRefundPayment } = payments
      payments.cancelOrRefundPayment = async (payment) => {
        const done = await cancelOrRefundPayment.call(payments, payment)
        refundRecords.push({ ...refundsOf(payment.id)[0]! })
        return done
      }
    },
    'cancelOrRefundPayment threw: gave the payment back 4 times',
  ],
  [
    'answers a refund as a void',
    (s) => {
      const payments = s.paymentService
      const { cancelOrRefundPayment } = payments
      payments.cancelOrRefundPayment = async (payment) => {
        await cancelOrRefundPayment.call(payments, payment)
        return 'cancelled'
      }
    },
    'cancelOrRefundPayment threw: a paid payment is not answered refunded every time',
  ],
  [
    'gives back a payment nobody paid',
    (s) => {
      const payments = s.paymentService
      const { cancelOrRefundPayment } = payments
      payments.cancelOrRefundPayment = (payment) =>
        cancelOrRefundPayment
          .call(payments, payment)
          .catch(() => 'refunded' as const)
    },
    'cancelOrRefundPayment threw: gave back a payment nobody paid',
  ],
  [
    'reads a payment given back as cancelled',
    (s) => {
      const payments = s.paymentService
      const { getPaymentResult } = payments
      payments.getPaymentResult = async (paymentId, params) => {
        const result = await getPaymentResult.call(payments, paymentId, params)
        return refundsOf(paymentId).length > 0
          ? { ...result, status: 'cancelled' as const }
          : result
      }
    },
    'getPaymentResult threw: a paid payment given back reads as cancelled',
  ],
  [
    'closes nothing',
    (s) => (s.paymentService.cancelPayment = async () => true),
    'cancelPayment threw: the closed payment can still pay',
  ],
  [
    'answers an unknown payment',
    (s) => {
      const payments = s.paymentService
      const { getPaymentResult } = payments
      payments.getPaymentResult = (paymentId, params) =>
        getPaymentResult.call(payments, paymentId, params).catch(() => ({
          cartId: 'cart-1',
          amount: {
            regularPriceInCents: 0,
            currency: 'EUR',
            fractionDigits: 2,
          },
          status: 'failed' as const,
        }))
    },
    'getPaymentResult threw: an unknown payment is not refused with 404',
  ],
]
for (const [label, sabotage, problem] of sabotages) {
  it(`names a payment port that ${label}`, async () => {
    const problems = await contract(sabotage)
    assert.ok(problems.includes(problem), problems.join('\n'))
  })
}

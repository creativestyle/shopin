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

const price = (regularPriceInCents: number, currency = 'EUR') => ({
  regularPriceInCents,
  currency,
  fractionDigits: 2,
})

// The pretend provider: none for Canada, invoice for four billing countries up to 5,000, direct debit in euros only
const METHODS = [
  {
    query: { country: 'DE', amount: price(1990) },
    ids: ['invoice', 'prepayment', 'direct-debit'],
  },
  {
    query: { country: 'US', amount: price(1990, 'USD') },
    ids: ['invoice', 'prepayment'],
  },
  {
    query: { country: 'FR', amount: price(1990) },
    ids: ['prepayment', 'direct-debit'],
  },
  {
    query: { country: 'DE', amount: price(500001) },
    ids: ['prepayment', 'direct-debit'],
  },
  {
    query: { amount: price(1990) },
    ids: ['invoice', 'prepayment', 'direct-debit'],
  },
  // Nothing to pay is still paid through a method
  {
    query: { country: 'DE', amount: price(0) },
    ids: ['invoice', 'prepayment', 'direct-debit'],
  },
  { query: { country: 'CA', amount: price(1990, 'USD') }, ids: [] },
  // Yen have no minor units: ¥10,000 is above invoice's limit
  {
    query: {
      country: 'DE',
      amount: { regularPriceInCents: 10000, currency: 'JPY' },
    },
    ids: ['prepayment'],
  },
]

function contract(sabotage?: (services: Services) => void) {
  const services = newServices()
  sabotage?.(services)
  return paymentContract({
    services,
    methods: METHODS,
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

// A target must show the port answers by the query: one query, or one list for all, proves nothing
const blindTargets: [string, typeof METHODS][] = [
  ['a single query', METHODS.slice(0, 1)],
  ['queries that all expect the same list', [METHODS[0]!, METHODS[4]!]],
]
for (const [label, methods] of blindTargets) {
  it(`names a target with ${label}`, async () => {
    const problems = await paymentContract({
      services: newServices(),
      methods,
    })
    assert.ok(
      problems.includes(
        'methods: name queries the provider answers differently'
      ),
      problems.join('\n')
    )
  })
}

// The suite itself: a method that answers a valid shape but does nothing, or the wrong thing, is named
const sabotages: [string, (services: Services) => void, string][] = [
  [
    'offers every cart the same methods',
    (s) => {
      const payments = s.paymentService
      const { getPaymentMethods } = payments
      payments.getPaymentMethods = () =>
        getPaymentMethods.call(payments, { amount: price(1990) })
    },
    'getPaymentMethods threw: offers [invoice, prepayment, direct-debit] for US, 1990 USD, not [invoice, prepayment]',
  ],
  [
    'offers a method without a provider',
    (s) => {
      const payments = s.paymentService
      const { getPaymentMethods } = payments
      payments.getPaymentMethods = async (query) => {
        const answer = await getPaymentMethods.call(payments, query)
        return {
          paymentMethods: answer.paymentMethods.map((method) => ({
            ...method,
            provider: undefined as unknown as string,
          })),
        }
      }
    },
    'getPaymentMethods: paymentMethods.0.provider Invalid input: expected string, received undefined',
  ],
  [
    "changes the provider's order",
    (s) => {
      const payments = s.paymentService
      const { getPaymentMethods } = payments
      payments.getPaymentMethods = async (query) => {
        const answer = await getPaymentMethods.call(payments, query)
        return { paymentMethods: answer.paymentMethods.reverse() }
      }
    },
    'getPaymentMethods threw: offers [prepayment, invoice] for US, 1990 USD, not [invoice, prepayment]',
  ],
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

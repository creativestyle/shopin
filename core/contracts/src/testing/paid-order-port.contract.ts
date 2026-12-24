import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { BasicPriceResponse } from '../core/basic-price'
import { OrderRefusalSchema } from '../cart/payment-method'
import type {
  CartPaymentService,
  ConfirmedPayment,
  PaidOrderService,
  PaymentAttempt,
} from '../core/data-source-interfaces'

export interface PaidOrderPortContractSetup {
  /** The integration's cart payment port (the shopper's session) and its paid-order port (the shop itself). */
  services: () => Promise<{
    cartPayment: CartPaymentService
    paidOrder: PaidOrderService
  }>
  /** A new cart holding an item, with a payment method chosen; its id and total. */
  newCart: (cartPayment: CartPaymentService) => Promise<{
    cartId: string
    total: BasicPriceResponse
  }>
  /** Adds an item to the cart; its new total. */
  addItem: (cartId: string) => Promise<BasicPriceResponse>
  /** Deletes the cart, as the platform does with an idle one. */
  removeCart: (cartId: string) => Promise<void>
  /** The attempt's state read from the payment itself, not through its cart. */
  attemptState: (
    paymentId: string
  ) => Promise<PaymentAttempt['state'] | undefined>
  /** Whether the payment's giving back is recorded (markRefunded), read from the payment itself. */
  refundRecorded: (paymentId: string) => Promise<boolean>
}

/**
 * What every commerce integration does with payment attempts and the order they pay for, whichever platform is
 * behind it. The BFF's settling (which asks the payment provider) builds on exactly these answers.
 */
export function describePaidOrderPortContract(
  name: string,
  setup: PaidOrderPortContractSetup
) {
  const start = async () => {
    const services = await setup.services()
    return { ...services, ...(await setup.newCart(services.cartPayment)) }
  }
  const latestAttempt = async (
    cartPayment: CartPaymentService,
    cartId: string
  ) => (await cartPayment.getPaymentAttempts(cartId)).at(-1)?.id
  /** A payment the provider confirmed, started on the cart after its latest attempt. */
  const startPaid = async (
    cartPayment: CartPaymentService,
    cartId: string,
    amount: BasicPriceResponse
  ): Promise<ConfirmedPayment> => {
    const id = `contract-${randomUUID()}`
    const after = await latestAttempt(cartPayment, cartId)
    await cartPayment.startPayment(cartId, { id, amount, after })
    return { id, amount, status: 'paid' }
  }

  describe(`${name} paid-order port: attempts and orders`, () => {
    it('orders the cart for its attempt, and the order names that payment', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)

      const order = await paidOrder.createOrder(cartId, payment)

      assert.partialDeepStrictEqual(await paidOrder.findOrder(cartId), {
        order: { id: order?.id },
        paymentId: payment.id,
      })
    })

    it('orders the same payment once: a second order is refused and the first stays', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      const order = await paidOrder.createOrder(cartId, payment)

      await assert.rejects(paidOrder.createOrder(cartId, payment), {
        status: 409,
      })
      assert.partialDeepStrictEqual(await paidOrder.findOrder(cartId), {
        order: { id: order?.id },
        paymentId: payment.id,
      })
    })

    it('orders nothing for a second payment of the cart, and keeps it refund due', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const first = await startPaid(cartPayment, cartId, total)
      const second = await startPaid(cartPayment, cartId, total)
      await paidOrder.createOrder(cartId, first)

      await assert.rejects(paidOrder.createOrder(cartId, second), {
        status: 409,
      })
      await paidOrder.markRefundDue(cartId, second)

      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: first.id, state: 'paid' },
        { id: second.id, state: 'refundDue' },
      ])
      assert.equal((await paidOrder.findOrder(cartId))?.paymentId, first.id)
    })

    it('never orders an attempt marked refund due, even once the amounts match', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      const grown = await setup.addItem(cartId)
      assert.equal(await paidOrder.createOrder(cartId, payment), null)

      await paidOrder.markRefundDue(cartId, payment)
      await paidOrder.markRefundDue(cartId, payment)

      await assert.rejects(
        paidOrder.createOrder(cartId, { ...payment, amount: grown }),
        { status: 422 }
      )
      assert.equal(await paidOrder.findOrder(cartId), null)
      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: payment.id, state: 'refundDue' },
      ])
    })

    it('answers the reason an attempt was first marked refund due with, also marked again and once the cart changed', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)

      await paidOrder.markRefundDue(cartId, {
        ...payment,
        refused: 'missingPrice',
      })
      await paidOrder.markRefundDue(cartId, payment)
      await paidOrder.markRefundDue(cartId, {
        ...payment,
        refused: 'missingTaxRate',
      })
      await setup.addItem(cartId)

      await assert.rejects(
        paidOrder.createOrder(cartId, payment),
        (error: { status?: number; getResponse?: () => unknown }) => {
          assert.equal(error.status, 422)
          assert.deepEqual(
            OrderRefusalSchema.safeParse(error.getResponse?.()).data,
            { reason: 'missingPrice' }
          )
          return true
        }
      )
      assert.equal(await paidOrder.findOrder(cartId), null)
    })

    it('starts one attempt of two started at once, the first and a later one alike: the other is refused (409)', async () => {
      const { cartPayment, cartId, total } = await start()
      const startTwice = async () => {
        const ids = [`contract-${randomUUID()}`, `contract-${randomUUID()}`]
        const after = await latestAttempt(cartPayment, cartId)
        const results = await Promise.allSettled(
          ids.map((id) =>
            cartPayment.startPayment(cartId, { id, amount: total, after })
          )
        )
        const refused = results.filter((r) => r.status === 'rejected')
        assert.equal(refused.length, 1)
        assert.equal(refused[0]?.reason?.status, 409)
        return ids[results.findIndex((r) => r.status === 'fulfilled')]
      }

      const first = await startTwice()
      const later = await startTwice()

      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: first, state: 'started' },
        { id: later, state: 'started' },
      ])
    })

    it('refuses a start checked before another attempt began (409), the first and a later one alike', async () => {
      const { cartPayment, cartId, total } = await start()
      const startAfter = (after: string | undefined) => {
        const id = `contract-${randomUUID()}`
        return cartPayment
          .startPayment(cartId, { id, amount: total, after })
          .then(() => id)
      }

      const first = await startAfter(undefined)
      await assert.rejects(startAfter(undefined), { status: 409 })
      const later = await startAfter(first)
      await assert.rejects(startAfter(first), { status: 409 })

      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: first, state: 'started' },
        { id: later, state: 'started' },
      ])
    })

    it('marks a payment refund due even when its cart is gone', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      await setup.removeCart(cartId)

      await paidOrder.markRefundDue(cartId, payment)

      assert.equal(await setup.attemptState(payment.id), 'refundDue')
    })

    it('leaves the attempt that ordered the cart alone: the order still names it', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      const order = await paidOrder.createOrder(cartId, payment)

      await paidOrder.markRefundDue(cartId, payment)

      assert.equal(await setup.attemptState(payment.id), 'paid')
      const found = await paidOrder.findOrder(cartId)
      assert.equal(found?.order.id, order?.id)
      assert.equal(found?.paymentId, payment.id)
    })

    it('records a refund-due payment as given back, once however often, and still never orders it', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      await paidOrder.markRefundDue(cartId, payment)
      assert.equal(await setup.refundRecorded(payment.id), false)

      await paidOrder.markRefunded(cartId, payment)
      await paidOrder.markRefunded(cartId, payment)

      assert.equal(await setup.refundRecorded(payment.id), true)
      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: payment.id, state: 'refundDue' },
      ])
      await assert.rejects(paidOrder.createOrder(cartId, payment), {
        status: 422,
      })
    })

    it('records a payment as given back even when its cart is gone', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      await paidOrder.markRefundDue(cartId, payment)
      await setup.removeCart(cartId)

      await paidOrder.markRefunded(cartId, payment)

      assert.equal(await setup.refundRecorded(payment.id), true)
    })

    it('records nothing given back for a payment not marked refund due', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)

      await paidOrder.markRefunded(cartId, payment)

      assert.equal(await setup.refundRecorded(payment.id), false)
      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: payment.id, state: 'started' },
      ])
      assert.ok(await paidOrder.createOrder(cartId, payment))
    })

    it('reads a started attempt as started until it pays for the order', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)

      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: payment.id, state: 'started' },
      ])
      await paidOrder.createOrder(cartId, payment)
      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [
        { id: payment.id, state: 'paid' },
      ])
    })

    it('marks nothing for a payment that was never started on the cart', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()

      await paidOrder.markRefundDue(cartId, {
        id: `contract-${randomUUID()}`,
        amount: total,
        status: 'paid',
      })

      assert.deepEqual(await cartPayment.getPaymentAttempts(cartId), [])
    })

    it('refuses to order a payment that was never started on the cart', async () => {
      const { paidOrder, cartId, total } = await start()

      await assert.rejects(
        paidOrder.createOrder(cartId, {
          id: `contract-${randomUUID()}`,
          amount: total,
          status: 'paid',
        }),
        { status: 422 }
      )
      assert.equal(await paidOrder.findOrder(cartId), null)
    })
  })
}

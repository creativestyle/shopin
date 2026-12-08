import { randomUUID } from 'node:crypto'
import { describe, expect, it } from '@jest/globals'
import type { BasicPriceResponse } from '../core/basic-price'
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

      expect(await paidOrder.findOrder(cartId)).toEqual({
        order: expect.objectContaining({ id: order?.id }),
        paymentId: payment.id,
      })
    })

    it('orders the same payment once: a second order is refused and the first stays', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      const order = await paidOrder.createOrder(cartId, payment)

      await expect(
        paidOrder.createOrder(cartId, payment)
      ).rejects.toMatchObject({ status: 409 })
      expect(await paidOrder.findOrder(cartId)).toEqual({
        order: expect.objectContaining({ id: order?.id }),
        paymentId: payment.id,
      })
    })

    it('orders nothing for a second payment of the cart, and keeps it refund due', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const first = await startPaid(cartPayment, cartId, total)
      const second = await startPaid(cartPayment, cartId, total)
      await paidOrder.createOrder(cartId, first)

      await expect(paidOrder.createOrder(cartId, second)).rejects.toMatchObject(
        {
          status: 409,
        }
      )
      await paidOrder.markRefundDue(cartId, second)

      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
        { id: first.id, state: 'paid' },
        { id: second.id, state: 'refundDue' },
      ])
      expect((await paidOrder.findOrder(cartId))?.paymentId).toBe(first.id)
    })

    it('never orders an attempt marked refund due, even once the amounts match', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      const grown = await setup.addItem(cartId)
      expect(await paidOrder.createOrder(cartId, payment)).toBeNull()

      await paidOrder.markRefundDue(cartId, payment)
      await paidOrder.markRefundDue(cartId, payment)

      await expect(
        paidOrder.createOrder(cartId, { ...payment, amount: grown })
      ).rejects.toMatchObject({ status: 422 })
      expect(await paidOrder.findOrder(cartId)).toBeNull()
      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
        { id: payment.id, state: 'refundDue' },
      ])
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
        expect(results.filter((r) => r.status === 'rejected')).toEqual([
          {
            status: 'rejected',
            reason: expect.objectContaining({ status: 409 }),
          },
        ])
        return ids[results.findIndex((r) => r.status === 'fulfilled')]
      }

      const first = await startTwice()
      const later = await startTwice()

      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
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
      await expect(startAfter(undefined)).rejects.toMatchObject({ status: 409 })
      const later = await startAfter(first)
      await expect(startAfter(first)).rejects.toMatchObject({ status: 409 })

      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
        { id: first, state: 'started' },
        { id: later, state: 'started' },
      ])
    })

    it('marks a payment refund due even when its cart is gone', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)
      await setup.removeCart(cartId)

      await paidOrder.markRefundDue(cartId, payment)

      expect(await setup.attemptState(payment.id)).toBe('refundDue')
    })

    it('reads a started attempt as started until it pays for the order', async () => {
      const { cartPayment, paidOrder, cartId, total } = await start()
      const payment = await startPaid(cartPayment, cartId, total)

      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
        { id: payment.id, state: 'started' },
      ])
      await paidOrder.createOrder(cartId, payment)
      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([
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

      expect(await cartPayment.getPaymentAttempts(cartId)).toEqual([])
    })

    it('refuses to order a payment that was never started on the cart', async () => {
      const { paidOrder, cartId, total } = await start()

      await expect(
        paidOrder.createOrder(cartId, {
          id: `contract-${randomUUID()}`,
          amount: total,
          status: 'paid',
        })
      ).rejects.toMatchObject({ status: 422 })
      expect(await paidOrder.findOrder(cartId)).toBeNull()
    })
  })
}

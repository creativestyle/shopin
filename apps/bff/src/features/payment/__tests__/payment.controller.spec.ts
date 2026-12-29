import { ServiceUnavailableException } from '@nestjs/common'
import { PaymentNotifyController } from '../payment.controller'

function createController(settled: object) {
  const settle = jest.fn(async () => settled)
  return {
    controller: new PaymentNotifyController({ settle } as never),
    settle,
  }
}

describe('PaymentNotifyController.notify', () => {
  it.each([
    ['paid', { status: 'paid', order: { id: 'order-1' } }],
    ['unordered and given back', { status: 'unordered' }],
    ['pending', { status: 'pending' }],
  ])('handles a payment %s', async (_label, settled) => {
    const { controller, settle } = createController(settled)

    await expect(controller.notify({ paymentId: 'pay-1' })).resolves.toBe(
      undefined
    )
    expect(settle).toHaveBeenCalledWith('pay-1')
  })

  it('answers 503 for a payment not ordered and not given back yet, so the provider sends it again', async () => {
    const { controller } = createController({
      status: 'unordered',
      givenBack: false,
    })

    await expect(
      controller.notify({ paymentId: 'pay-1' })
    ).rejects.toBeInstanceOf(ServiceUnavailableException)
  })

  it('answers 503 for a payment whose refund-due mark was refused', async () => {
    const settle = jest.fn(async () => {
      throw new ServiceUnavailableException()
    })
    const controller = new PaymentNotifyController({ settle } as never)

    await expect(
      controller.notify({ paymentId: 'pay-1' })
    ).rejects.toBeInstanceOf(ServiceUnavailableException)
  })
})

import { BadRequestException, NotFoundException } from '@nestjs/common'
import { DEMO_PAYMENT_INTERFACE } from '@core/contracts/cart/payment-method'
import { PaymentService } from '../payment.service'

const OWN_CART_ID = 'own-cart'

function createService(psp: string | null = 'mock') {
  const cartPaymentService = {
    recordPaymentAuthorization: jest.fn(),
    setPaymentMethod: jest.fn(),
  }
  const paymentService = {
    getPaymentMethods: jest.fn().mockResolvedValue({
      paymentMethods: [
        { id: 'invoice', paymentInterface: DEMO_PAYMENT_INTERFACE },
      ],
    }),
  }
  const cartIdService = {
    getGuestCartId: jest.fn().mockResolvedValue(OWN_CART_ID),
    getLoggedInCartId: jest.fn().mockResolvedValue(undefined),
  }
  const tokenProvider = { getAuthStatus: jest.fn().mockResolvedValue(false) }
  const dataSourceFactory = {
    getServices: () => ({ cartPaymentService, paymentService }),
    getCapabilities: () => ({ integrations: { psp } }),
  }
  const cartService = {
    getOrCreateCartId: jest.fn().mockResolvedValue(OWN_CART_ID),
  }

  const service = new PaymentService(
    dataSourceFactory as never,
    cartService as never,
    cartIdService as never,
    tokenProvider as never
  )
  return { service, cartPaymentService, cartIdService, tokenProvider }
}

describe('PaymentService.authorizeDemoPayment', () => {
  it('authorizes the demo payment of the caller’s own cart', async () => {
    const { service, cartPaymentService } = createService()

    await service.authorizeDemoPayment(OWN_CART_ID)

    expect(cartPaymentService.recordPaymentAuthorization).toHaveBeenCalledWith(
      OWN_CART_ID,
      DEMO_PAYMENT_INTERFACE
    )
  })

  it.each([
    ['another provider', 'mollie'],
    ['no provider', null],
  ])('answers 404 with %s configured', async (_, psp) => {
    const { service, cartPaymentService } = createService(psp)

    await expect(
      service.authorizeDemoPayment(OWN_CART_ID)
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(cartPaymentService.recordPaymentAuthorization).not.toHaveBeenCalled()
  })

  it('rejects a cart id that is not in the caller’s cookie with 404', async () => {
    const { service, cartPaymentService } = createService()

    await expect(
      service.authorizeDemoPayment('someone-elses-cart')
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(cartPaymentService.recordPaymentAuthorization).not.toHaveBeenCalled()
  })

  it('checks the logged-in cookie for a signed-in shopper', async () => {
    const { service, cartPaymentService, cartIdService, tokenProvider } =
      createService()
    tokenProvider.getAuthStatus.mockResolvedValue(true)
    cartIdService.getLoggedInCartId.mockResolvedValue(OWN_CART_ID)
    cartIdService.getGuestCartId.mockResolvedValue(undefined)

    await service.authorizeDemoPayment(OWN_CART_ID)

    expect(cartPaymentService.recordPaymentAuthorization).toHaveBeenCalledTimes(
      1
    )
  })

  it('ignores the guest cookie for a signed-in shopper', async () => {
    const { service, cartPaymentService, cartIdService, tokenProvider } =
      createService()
    tokenProvider.getAuthStatus.mockResolvedValue(true)
    cartIdService.getGuestCartId.mockResolvedValue(OWN_CART_ID)
    cartIdService.getLoggedInCartId.mockResolvedValue('customer-cart')

    await expect(
      service.authorizeDemoPayment(OWN_CART_ID)
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(cartPaymentService.recordPaymentAuthorization).not.toHaveBeenCalled()
  })
})

describe('PaymentService.setPaymentMethod', () => {
  const request = {
    paymentMethodId: 'invoice',
    paymentInterface: DEMO_PAYMENT_INTERFACE,
    paymentMethodName: 'Invoice',
  }

  it('sets a payment method the provider offers', async () => {
    const { service, cartPaymentService } = createService()

    await service.setPaymentMethod(request)

    expect(cartPaymentService.setPaymentMethod).toHaveBeenCalledWith(
      OWN_CART_ID,
      request
    )
  })

  it.each([
    ['an interface', { paymentInterface: 'mollie' }],
    ['a method', { paymentMethodId: 'credit-card' }],
  ])('refuses %s the provider does not offer', async (_, change) => {
    const { service, cartPaymentService } = createService()

    await expect(
      service.setPaymentMethod({ ...request, ...change })
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(cartPaymentService.setPaymentMethod).not.toHaveBeenCalled()
  })
})

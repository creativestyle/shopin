import { NotFoundException } from '@nestjs/common'
import { DEMO_PAYMENT_INTERFACE } from '@core/contracts/cart/payment-method'
import { PaymentService } from '../payment.service'

const OWN_CART_ID = 'own-cart'

describe('PaymentService.authorizeDemoPayment', () => {
  let cartPaymentService: { recordPaymentAuthorization: jest.Mock }
  let cartIdService: {
    getGuestCartId: jest.Mock
    getLoggedInCartId: jest.Mock
  }
  let tokenProvider: { getAuthStatus: jest.Mock }
  let service: PaymentService

  beforeEach(() => {
    cartPaymentService = { recordPaymentAuthorization: jest.fn() }
    cartIdService = {
      getGuestCartId: jest.fn().mockResolvedValue(OWN_CART_ID),
      getLoggedInCartId: jest.fn().mockResolvedValue(undefined),
    }
    tokenProvider = { getAuthStatus: jest.fn().mockResolvedValue(false) }
    const dataSourceFactory = {
      getServices: () => ({ cartPaymentService }),
    }

    service = new PaymentService(
      dataSourceFactory as never,
      {} as never,
      cartIdService as never,
      tokenProvider as never
    )
  })

  it('authorizes the demo payment of the caller’s own cart', async () => {
    await service.authorizeDemoPayment(OWN_CART_ID)

    expect(cartPaymentService.recordPaymentAuthorization).toHaveBeenCalledWith(
      OWN_CART_ID,
      DEMO_PAYMENT_INTERFACE
    )
  })

  it('rejects a cart id that is not in the caller’s cookie with 404', async () => {
    await expect(
      service.authorizeDemoPayment('someone-elses-cart')
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(cartPaymentService.recordPaymentAuthorization).not.toHaveBeenCalled()
  })

  it('checks the logged-in cookie for a signed-in shopper', async () => {
    tokenProvider.getAuthStatus.mockResolvedValue(true)
    cartIdService.getLoggedInCartId.mockResolvedValue(OWN_CART_ID)
    cartIdService.getGuestCartId.mockResolvedValue(undefined)

    await service.authorizeDemoPayment(OWN_CART_ID)

    expect(cartPaymentService.recordPaymentAuthorization).toHaveBeenCalledTimes(
      1
    )
  })
})

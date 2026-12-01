import { CartPaymentService, CartService } from '../services'

function createServices() {
  const languageProvider = { getCurrentLanguage: () => 'en-US' } as never
  const cartService = new CartService(
    languageProvider,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { getOwner: async () => undefined } as never
  )
  return {
    cartService,
    cartPaymentService: new CartPaymentService(cartService, languageProvider),
  }
}

const request = {
  paymentMethodId: 'prepayment',
  paymentInterface: 'mocked',
  paymentMethodName: 'Prepayment',
}

describe('mock CartPaymentService', () => {
  it('keeps the localized payment method names', async () => {
    const { cartService, cartPaymentService } = createServices()
    const { id } = await cartService.createCart()
    const localizedDescription = { en: 'Prepayment (EN)', de: 'Vorkasse' }

    const cart = await cartPaymentService.setPaymentMethod(id, {
      ...request,
      localizedDescription,
    })

    expect(cart.paymentInfo?.payments?.[0]?.paymentMethodInfo).toEqual({
      method: 'prepayment',
      paymentInterface: 'mocked',
      name: localizedDescription,
    })
  })

  it('names the payment method in the current language without localized names', async () => {
    const { cartService, cartPaymentService } = createServices()
    const { id } = await cartService.createCart()

    const cart = await cartPaymentService.setPaymentMethod(id, request)

    expect(cart.paymentInfo?.payments?.[0]?.paymentMethodInfo?.name).toEqual({
      'en-US': 'Prepayment',
    })
  })
})

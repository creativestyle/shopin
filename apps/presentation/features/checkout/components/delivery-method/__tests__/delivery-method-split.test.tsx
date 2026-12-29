import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { CartResponse } from '@core/contracts/cart/cart'
import { DeliveryMethodSplit } from '../delivery-method-split'

const price = { regularPriceInCents: 300, currency: 'EUR' }
const priced = { price, total: price }
const mockSetMethod = jest.fn()
const mockNextStep = jest.fn()
let mockCart: CartResponse

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      [ns ? `${ns}.${key}` : key, ...Object.values(values ?? {})].join(' '),
  useLocale: () => 'en-US',
}))
jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart }),
}))
jest.mock('@/features/address/use-format-address-lines', () => ({
  useFormatAddressLines: () => [],
}))
jest.mock('../../../hooks/use-checkout-service', () => ({
  useCheckoutService: () => ({
    checkoutService: {
      getShippingMethods: async () => ({
        shippingMethods: [
          { id: 'standard', name: 'Standard', price, isDefault: true },
          { id: 'express', name: 'Express', price },
        ],
      }),
    },
  }),
}))
jest.mock('../../../hooks/use-shipping-split', () => ({
  useShippingSplit: () => ({
    handleSetSplitShippingMethod: mockSetMethod,
    isPending: false,
  }),
}))
jest.mock('../../checkout-steps-frame/use-checkout-navigation', () => ({
  useCheckoutNavigation: () => ({ handleNextStep: mockNextStep }),
}))
jest.mock('../../checkout-steps-frame/use-checkout-button-label', () => ({
  useCheckoutButtonLabel: () => 'Continue',
}))

function renderSplit() {
  mockCart = {
    id: 'cart-1',
    lineItems: [
      { id: 'line-1', productId: 'p-1', quantity: 3, name: 'Shirt', ...priced },
    ],
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 3,
    shippingSplit: [
      {
        key: 'home',
        address: { city: 'Berlin' },
        lines: [{ lineItemId: 'line-1', quantity: 2 }],
        shippingInfo: {
          shippingMethodId: 'standard',
          shippingMethodName: 'Standard',
          price,
        },
      },
      {
        key: 'gift',
        address: { city: 'Hamburg' },
        lines: [{ lineItemId: 'line-1', quantity: 1 }],
      },
    ],
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeliveryMethodSplit />
    </QueryClientProvider>
  )
}

const LABEL = 'checkout.deliveryMethod.split.methodsLabel'

describe('DeliveryMethodSplit', () => {
  beforeEach(() => {
    mockSetMethod.mockReset().mockResolvedValue({})
    mockNextStep.mockReset()
  })

  it('offers a delivery method per address, each group named by its address', async () => {
    renderSplit()

    expect(
      await screen.findByRole('radiogroup', { name: `${LABEL} 1` })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('radiogroup', { name: `${LABEL} 2` })
    ).toBeInTheDocument()
  })

  it('names each radio by its own address group, also for a method both addresses offer', async () => {
    renderSplit()
    await screen.findByRole('radiogroup', { name: `${LABEL} 2` })

    const radios = screen.getAllByRole('radio')
    expect(new Set(radios.map((radio) => radio.id)).size).toBe(radios.length)
    for (const radio of radios) {
      const label = document.getElementById(
        radio.getAttribute('aria-labelledby') ?? ''
      )
      expect(label?.closest('[role="radiogroup"]')).toBe(
        radio.closest('[role="radiogroup"]')
      )
    }
  })

  it('saves the methods that changed, then moves on', async () => {
    renderSplit()
    const gift = await screen.findByRole('radiogroup', { name: `${LABEL} 2` })

    await userEvent.click(
      screen.getAllByRole('radio').filter((r) => gift.contains(r))[1]!
    )
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // home keeps its method: only gift is saved
    expect(mockSetMethod).toHaveBeenCalledTimes(1)
    expect(mockSetMethod).toHaveBeenCalledWith({
      key: 'gift',
      shippingMethodId: 'express',
    })
    expect(mockNextStep).toHaveBeenCalled()
  })
})

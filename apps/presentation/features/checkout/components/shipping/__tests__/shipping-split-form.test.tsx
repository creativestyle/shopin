import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CartResponse } from '@core/contracts/cart/cart'
import { ShippingSplitForm } from '../shipping-split-form'

const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'ada@example.com',
}
const price = { regularPriceInCents: 1000, currency: 'EUR' }
const priced = { price, total: price }

let mockCart: CartResponse
const mockSetSplit = jest.fn()
const mockNextStep = jest.fn()

jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      [ns ? `${ns}.${key}` : key, ...Object.values(values ?? {})].join(' '),
  useLocale: () => 'en-US',
}))
jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart }),
}))
jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({ isLoggedIn: false }),
}))
jest.mock('@/features/customer/customer-use-customer-addresses', () => ({
  useCustomerAddresses: () => ({ addresses: [] }),
}))
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { shippingCountries: ['DE'] } }),
}))
jest.mock('@/features/address/use-format-address-lines', () => ({
  useFormatAddressLines: (address?: { city?: string }) =>
    address?.city ? [address.city] : [],
}))
jest.mock('../../checkout-steps-frame/use-checkout-navigation', () => ({
  useCheckoutNavigation: () => ({ handleNextStep: mockNextStep }),
}))
jest.mock('../../checkout-steps-frame/use-checkout-button-label', () => ({
  useCheckoutButtonLabel: () => 'Continue',
}))
jest.mock('../../../hooks/use-shipping-split', () => ({
  useShippingSplit: () => ({
    handleSetShippingSplit: mockSetSplit,
    isPending: false,
  }),
}))

function cart(shippingSplit?: CartResponse['shippingSplit']): CartResponse {
  return {
    id: 'cart-1',
    lineItems: [
      { id: 'line-1', productId: 'p-1', quantity: 3, name: 'Shirt', ...priced },
    ],
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 3,
    splittable: true,
    shippingAddress: ADDRESS,
    shippingSplit,
  }
}

const SPLIT = 'checkout.shipping.split'

beforeEach(() => {
  mockSetSplit.mockReset()
  mockNextStep.mockReset()
})

describe('ShippingSplitForm', () => {
  it('names every quantity control by its item and address', () => {
    mockCart = cart()

    render(<ShippingSplitForm />)

    expect(
      screen.getByRole('group', { name: `${SPLIT}.quantityLabel Shirt 1` })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: `${SPLIT}.quantityLabel Shirt 2` })
    ).toBeInTheDocument()
  })

  it('announces what is missing and sends nothing while an address is empty', async () => {
    mockCart = cart()

    render(<ShippingSplitForm />)
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(mockSetSplit).not.toHaveBeenCalled()
    const problems = screen
      .getByText(`${SPLIT}.errors.noAddress 2`)
      .closest('[aria-live]')
    expect(problems).toHaveAttribute('aria-live', 'assertive')
    expect(problems).toHaveFocus()
    expect(screen.getByText(`${SPLIT}.errors.noItems 2`)).toBeInTheDocument()
  })

  it('sends the split and moves on when every item has an address', async () => {
    mockCart = cart([
      {
        key: 'home',
        address: ADDRESS,
        lines: [{ lineItemId: 'line-1', quantity: 2 }],
      },
      {
        key: 'gift',
        address: { ...ADDRESS, city: 'Hamburg' },
        lines: [{ lineItemId: 'line-1', quantity: 1 }],
      },
    ])
    mockSetSplit.mockResolvedValue(mockCart)

    render(<ShippingSplitForm />)
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(mockSetSplit).toHaveBeenCalledWith({
      shipping: [
        expect.objectContaining({
          key: 'home',
          lines: [{ lineItemId: 'line-1', quantity: 2 }],
        }),
        expect.objectContaining({
          key: 'gift',
          lines: [{ lineItemId: 'line-1', quantity: 1 }],
        }),
      ],
    })
    expect(mockNextStep).toHaveBeenCalled()
  })

  it('moves focus to adding an address when a removed address had it', async () => {
    mockCart = cart()

    render(<ShippingSplitForm />)
    await userEvent.click(
      screen.getByRole('button', { name: `${SPLIT}.addAddress` })
    )
    await userEvent.click(
      screen.getByRole('button', { name: `${SPLIT}.removeAddress 3` })
    )

    expect(
      screen.queryByRole('button', { name: `${SPLIT}.removeAddress 3` })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: `${SPLIT}.addAddress` })
    ).toHaveFocus()
  })

  it('moves focus to adding an address after a removal, also from the full 10 when the button was not shown', async () => {
    mockCart = cart(
      Array.from({ length: 10 }, (_, index) => ({
        key: `address-${index + 1}`,
        address: ADDRESS,
        lines: index === 0 ? [{ lineItemId: 'line-1', quantity: 3 }] : [],
      }))
    )

    render(<ShippingSplitForm />)
    expect(
      screen.queryByRole('button', { name: `${SPLIT}.addAddress` })
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: `${SPLIT}.removeAddress 10` })
    )

    expect(
      screen.getByRole('button', { name: `${SPLIT}.addAddress` })
    ).toHaveFocus()
  })
})

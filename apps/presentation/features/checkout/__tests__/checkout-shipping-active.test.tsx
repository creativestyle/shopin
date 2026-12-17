import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CartResponse } from '@core/contracts/cart/cart'
import { ShippingActive } from '../checkout-shipping-active'

let mockCart: Partial<CartResponse>
const mockRemoveSplit = jest.fn()

jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart }),
}))
jest.mock('../hooks/use-set-address', () => ({
  useSetAddress: () => ({ handleSetAddress: jest.fn(), isPending: false }),
}))
jest.mock('../hooks/use-shipping-split', () => ({
  useShippingSplit: () => ({
    handleRemoveShippingSplit: mockRemoveSplit,
    isPending: false,
  }),
}))
jest.mock('../components/address-step/address-step-active', () => ({
  AddressStepActive: () => <div>one address</div>,
}))
jest.mock('../components/shipping/shipping-split-form', () => ({
  ShippingSplitForm: () => <div>several addresses</div>,
}))

const TOGGLE = 'checkout.shipping.split.toggle'
const split: CartResponse['shippingSplit'] = [
  { key: 'home', address: {}, lines: [] },
  { key: 'gift', address: {}, lines: [] },
]

describe('ShippingActive', () => {
  beforeEach(() => mockRemoveSplit.mockReset())

  it('offers the split only on a cart that can ship to several addresses', () => {
    mockCart = { splittable: false }

    render(<ShippingActive />)

    expect(
      screen.queryByRole('checkbox', { name: TOGGLE })
    ).not.toBeInTheDocument()
    expect(screen.getByText('one address')).toBeInTheDocument()
  })

  it('removes the split the cart holds when unchecked', async () => {
    mockCart = { splittable: true, shippingSplit: split }
    mockRemoveSplit.mockResolvedValue({ id: 'cart-1' })

    render(<ShippingActive />)
    expect(screen.getByText('several addresses')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: TOGGLE }))

    expect(mockRemoveSplit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('checkbox', { name: TOGGLE })).not.toBeChecked()
    expect(screen.getByText('one address')).toBeInTheDocument()
  })

  it('stays on several addresses when removing the split fails', async () => {
    mockCart = { splittable: true, shippingSplit: split }
    mockRemoveSplit.mockResolvedValue(null)

    render(<ShippingActive />)
    await userEvent.click(screen.getByRole('checkbox', { name: TOGGLE }))

    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeChecked()
    expect(screen.getByText('several addresses')).toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { EmptyCart } from '../empty-cart'
import { useCustomer } from '@/features/customer/customer-use-customer'

jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: jest.fn(),
}))
let signIn = true
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { signIn } }),
}))

const mockUseCustomer = jest.mocked(useCustomer)

function mockCustomer(state: { isLoggedIn: boolean; isLoading: boolean }) {
  mockUseCustomer.mockReturnValue(
    state as unknown as ReturnType<typeof useCustomer>
  )
}

describe('EmptyCart', () => {
  beforeEach(() => {
    signIn = true
  })

  it('says the cart is empty and links back to the shop', () => {
    mockCustomer({ isLoggedIn: true, isLoading: false })
    render(<EmptyCart />)

    expect(screen.getByText('cart.empty.message')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'cart.empty.continueShopping' })
    ).toHaveAttribute('href', '/')
  })

  it('offers sign-in to a guest', () => {
    mockCustomer({ isLoggedIn: false, isLoading: false })
    render(<EmptyCart />)

    expect(
      screen.getByRole('link', { name: 'cart.empty.signIn' })
    ).toHaveAttribute('href', '/sign-in')
  })

  it.each([
    ['a signed-in customer', { isLoggedIn: true, isLoading: false }],
    ['while the customer is loading', { isLoggedIn: false, isLoading: true }],
  ])('does not offer sign-in to %s', (_, state) => {
    mockCustomer(state)
    render(<EmptyCart />)

    expect(
      screen.queryByRole('link', { name: 'cart.empty.signIn' })
    ).not.toBeInTheDocument()
  })

  it('offers no sign-in and names no account in a shop without sign-in', () => {
    signIn = false
    mockCustomer({ isLoggedIn: false, isLoading: false })
    render(<EmptyCart />)

    expect(screen.getByText('cart.empty.title')).toBeInTheDocument()
    expect(screen.queryByText('cart.empty.message')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'cart.empty.signIn' })
    ).not.toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { cartWithTwoLines } from '@/test-utils/cart'
import { CartContent } from '../cart-content'

let mockCart: CartResponse
jest.mock('../cart-use-cart', () => ({ useCart: () => ({ cart: mockCart }) }))
// A line is only its remove button: focus is under test here
jest.mock('../components/cart-item/cart-item', () => ({
  CartItem: ({ item }: { item: { name: string } }) => (
    <button>{item.name}</button>
  ),
}))
jest.mock('../components/cart-summary', () => ({ CartSummary: () => null }))
jest.mock('../cart-extra', () => ({ CartExtra: () => null }))
jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({ isLoggedIn: true, isLoading: false }),
}))
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { signIn: true } }),
}))

const emptyCart = { ...cartWithTwoLines, lineItems: [], itemCount: 0 }

function renderCart(cart: CartResponse) {
  const page = () => (
    <>
      <input />
      <CartContent />
    </>
  )
  mockCart = cart
  const { rerender } = render(page())
  return {
    empty: () => {
      mockCart = emptyCart
      rerender(page())
    },
  }
}

const emptyMessage = () => screen.getByText('cart.empty.message')

describe('CartContent: focus when the cart turns empty', () => {
  it('moves to the empty-cart message when it was lost with the content', () => {
    const { empty } = renderCart(cartWithTwoLines)
    screen.getAllByRole('button')[0].focus()

    empty()

    expect(emptyMessage()).toHaveFocus()
  })

  it('is not taken by a cart that is empty from the start', () => {
    renderCart(emptyCart).empty()

    expect(emptyMessage()).toBeInTheDocument()
    expect(document.body).toHaveFocus()
  })

  it('stays where the shopper has it outside the content', () => {
    const { empty } = renderCart(cartWithTwoLines)
    screen.getByRole('textbox').focus()

    empty()

    expect(emptyMessage()).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveFocus()
  })
})

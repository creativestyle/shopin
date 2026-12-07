import { render, screen } from '@testing-library/react'
import type { CartResponse, LineItemResponse } from '@core/contracts/cart/cart'
import { CartContent } from '../cart-content'
import { useCart } from '../cart-use-cart'

jest.mock('../cart-use-cart', () => ({ useCart: jest.fn() }))
jest.mock('../components/cart-item/cart-item', () => ({
  CartItem: ({ item }: { item: LineItemResponse }) => (
    <div data-testid='cart-item'>{item.id}</div>
  ),
}))
jest.mock('../components/cart-summary', () => ({
  CartSummary: () => <div data-testid='cart-summary' />,
}))
jest.mock('../components/cart-actions', () => ({ CartActions: () => null }))
jest.mock('../cart-extra', () => ({ CartExtra: () => null }))
jest.mock('../components/empty-cart', () => ({
  EmptyCart: () => <div data-testid='empty-cart' />,
}))

const mockUseCart = jest.mocked(useCart)

function mockCartState(state: {
  cart?: CartResponse | null
  isLoading?: boolean
  error?: Error | null
}) {
  mockUseCart.mockReturnValue({
    cart: null,
    isLoading: false,
    error: null,
    ...state,
  } as unknown as ReturnType<typeof useCart>)
}

const cartWith = (lineItemIds: string[]) =>
  ({
    id: 'cart-1',
    itemCount: lineItemIds.length,
    lineItems: lineItemIds.map((id) => ({ id })),
  }) as CartResponse

describe('CartContent', () => {
  it('shows each line and the summary for a cart with items', () => {
    mockCartState({ cart: cartWith(['li-1', 'li-2']) })
    render(<CartContent />)

    expect(
      screen.getAllByTestId('cart-item').map((item) => item.textContent)
    ).toEqual(['li-1', 'li-2'])
    expect(screen.getByTestId('cart-summary')).toBeInTheDocument()
    expect(screen.queryByTestId('empty-cart')).not.toBeInTheDocument()
  })

  it.each([
    ['there is no cart', null],
    ['the last line was removed', cartWith([])],
  ])('shows the empty cart when %s', (_, cart) => {
    mockCartState({ cart })
    render(<CartContent />)

    expect(screen.getByTestId('empty-cart')).toBeInTheDocument()
    expect(screen.queryByTestId('cart-summary')).not.toBeInTheDocument()
  })

  it('shows an error when the cart cannot be loaded', () => {
    mockCartState({ error: new Error('down') })
    render(<CartContent />)

    expect(screen.getByRole('alert')).toHaveTextContent('cart.errors.fetchCart')
  })
})

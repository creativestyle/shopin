import { screen } from '@testing-library/react'
import { CartItem } from '../cart-item'
import { CartItemCompact } from '../cart-item-compact'
import { cartWithTwoLines } from '@/test-utils/cart'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderWithQueryClient } from '@/test-utils/render'

jest.mock('../../../hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: {} }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({ toggleWishlist: jest.fn() }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set() }),
}))

describe('CartItem', () => {
  it('has no accessibility violations in the cart page list', async () => {
    const { container } = renderWithQueryClient(
      <>
        {cartWithTwoLines.lineItems.map((item) => (
          <CartItem
            key={item.id}
            item={item}
          />
        ))}
      </>
    )

    await expectNoAxeViolations(container)
  })

  it.each([
    ['cart page', CartItem, 'text-primary'],
    ['mini cart', CartItemCompact, 'text-red-600'],
  ])(
    "shows the platform's line total next to the full one in the %s",
    (_, Line, reduced) => {
      const [line] = cartWithTwoLines.lineItems
      const total = { ...line.total, discountedPriceInCents: 1750 }
      const { container } = renderWithQueryClient(
        <Line item={{ ...line, total }} />
      )

      expect(container.querySelector('del')).toHaveTextContent(
        'common.originalPrice €20.00'
      )
      const charged = container.querySelector('ins')
      expect(charged).toHaveTextContent('common.reducedPrice €17.50')
      expect(charged?.parentElement).toHaveClass(reduced)
    }
  )

  // axe's label-content-name-mismatch rule is off in jsdom (see test-utils/axe.ts), so the name is checked here
  it('names the wishlist button by its visible text', () => {
    renderWithQueryClient(<CartItem item={cartWithTwoLines.lineItems[0]} />)

    expect(
      screen.getByRole('button', { name: 'cart.item.addToWishlist' })
    ).not.toHaveAttribute('aria-label')
  })
})

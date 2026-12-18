import { screen, within } from '@testing-library/react'
import { AddToCartModal } from '../add-to-cart-modal'
import { cartWithTwoLines } from '@/test-utils/cart'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { stubObservers } from '@/test-utils/observers'
import { renderWithQueryClient } from '@/test-utils/render'

jest.mock('../../cart-use-cart', () => ({
  useCart: () => ({ cart: cartWithTwoLines, refetch: jest.fn(), error: null }),
}))
jest.mock('../../hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: {} }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({ toggleWishlist: jest.fn() }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set() }),
}))

beforeAll(stubObservers)

describe('AddToCartModal with cart lines', () => {
  it('has no accessibility violations with its lines, summary, actions and the list of items not added', async () => {
    renderWithQueryClient(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
        notice={{
          message: 'Order added',
          notAdded: {
            message: 'Not everything could be added:',
            lines: [
              'Blue Shirt (no longer sold)',
              'Wool Socks (maximum quantity reached in your cart)',
            ],
          },
        }}
      />
    )

    // The check only covers what renders: the lines with the shirt's variant, the summary, its actions and the not-added list must be in the dialog.
    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getAllByRole('link', { name: /Shirt|Mug/ })
    ).toHaveLength(2)
    expect(within(dialog).getByText('Color:')).toBeInTheDocument()
    expect(
      within(within(dialog).getByRole('list')).getAllByRole('listitem')
    ).toHaveLength(2)
    expect(
      within(dialog).getByText('cart.summary.subtotal')
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('link', { name: 'cart.addToCartModal.goToCart' })
    ).toBeInTheDocument()

    await expectNoAxeViolations(dialog)
  })
})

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
  it('has no accessibility violations with its lines, summary and actions', async () => {
    renderWithQueryClient(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
      />
    )

    // The check only covers what renders: the lines, the summary and its actions must be in the dialog.
    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getAllByRole('link', { name: /Shirt|Mug/ })
    ).not.toHaveLength(0)
    expect(
      within(dialog).getByText('cart.summary.subtotal')
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('link', { name: 'cart.addToCartModal.goToCart' })
    ).toBeInTheDocument()

    await expectNoAxeViolations(dialog)
  })
})

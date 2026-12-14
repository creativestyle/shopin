import { screen } from '@testing-library/react'
import { AddToCartModal } from '../add-to-cart-modal'
import { useCart } from '../../cart-use-cart'
import { cartWithTwoLines } from '@/test-utils/cart'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderWithQueryClient } from '@/test-utils/render'
import { stubObservers } from '@/test-utils/observers'

jest.mock('../../cart-use-cart', () => ({ useCart: jest.fn() }))
jest.mock('../../hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: {} }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({ toggleWishlist: jest.fn() }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set() }),
}))

stubObservers()

describe('AddToCartModal', () => {
  it('has no accessibility violations while open', async () => {
    jest.mocked(useCart).mockReturnValue({
      cart: cartWithTwoLines,
      refetch: jest.fn(),
      error: null,
    } as unknown as ReturnType<typeof useCart>)
    renderWithQueryClient(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
      />
    )

    await expectNoAxeViolations(await screen.findByRole('dialog'))
  })
})

import { screen } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartContent } from '../cart-content'
import { cartWithTwoLines } from '@/test-utils/cart'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderWithQueryClient } from '@/test-utils/render'

const [shirt, mug] = cartWithTwoLines.lineItems
// 2 of the mug in the cart and one left; the shirt, listed after it, within its stock
const cart: CartResponse = {
  ...cartWithTwoLines,
  lineItems: [
    { ...mug, maxQuantity: 1 },
    { ...shirt, maxQuantity: 5 },
  ],
}

jest.mock('../cart-use-cart', () => ({
  useCart: () => ({ cart, isLoading: false, error: null }),
}))
jest.mock('../hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: {} }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({ toggleWishlist: jest.fn() }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set() }),
}))
// The lines are under test here, not the summary or what sits below them
jest.mock('../components/cart-summary', () => ({ CartSummary: () => null }))
jest.mock('../components/cart-actions', () => ({ CartActions: () => null }))
jest.mock('../cart-extra', () => ({ CartExtra: () => null }))

describe('CartContent with a line above its stock', () => {
  it('says so on that line only, and has no accessibility violations', async () => {
    const { container } = renderWithQueryClient(<CartContent />)

    const note = screen.getByText('cart.item.aboveStock')
    const [mugLink] = screen.getAllByRole('link', { name: /Mug/ })
    const [shirtLink] = screen.getAllByRole('link', { name: /Shirt/ })
    // Between the mug's link and the shirt's: on the mug's line
    expect(mugLink!.compareDocumentPosition(note)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(note.compareDocumentPosition(shirtLink!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    await expectNoAxeViolations(container)
  })
})

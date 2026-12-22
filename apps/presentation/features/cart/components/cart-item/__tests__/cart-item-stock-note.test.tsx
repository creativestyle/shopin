import { screen } from '@testing-library/react'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { CartItem } from '../cart-item'
import { CartItemCompactList } from '../../cart-item-compact-list'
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

const [shirt, mug] = cartWithTwoLines.lineItems
// 2 of the mug in the cart: one left, and none of the shirt
const short: LineItemResponse[] = [
  { ...shirt, quantity: 1, maxQuantity: 0 },
  { ...mug, maxQuantity: 1 },
]
const NOTE = 'cart.item.aboveStock'

describe('a cart line above its stock', () => {
  it('says so on each short line of the order summary (checkout steps), and has no accessibility violations', async () => {
    const { container } = renderWithQueryClient(
      <CartItemCompactList items={short} />
    )

    expect(screen.getAllByText(NOTE)).toHaveLength(2)
    await expectNoAxeViolations(container)
  })

  it('says so on the cart page line, and has no accessibility violations', async () => {
    const { container } = renderWithQueryClient(
      <CartItem
        item={short[1]!}
        stock={1}
      />
    )

    expect(screen.getByText(NOTE)).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('says so on each line of one variant that only together asks for more than its stock', () => {
    renderWithQueryClient(
      <CartItemCompactList
        items={[
          { ...mug, id: 'mug-a', quantity: 2, maxQuantity: 3 },
          { ...mug, id: 'mug-b', quantity: 2, maxQuantity: 3 },
          { ...shirt, quantity: 2, maxQuantity: 3 },
        ]}
      />
    )

    expect(screen.getAllByText(NOTE)).toHaveLength(2)
  })

  it('says nothing for lines that together pass a stock at the line cap, which may be more', () => {
    renderWithQueryClient(
      <CartItemCompactList
        items={[
          { ...mug, id: 'mug-a', quantity: 60, maxQuantity: 99 },
          { ...mug, id: 'mug-b', quantity: 60, maxQuantity: 99 },
        ]}
      />
    )

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
  })

  it('says nothing for a line within its stock or one that tracks none', () => {
    renderWithQueryClient(
      <CartItemCompactList
        items={[
          { ...mug, maxQuantity: 2 },
          { ...shirt, maxQuantity: undefined },
        ]}
      />
    )

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
  })
})

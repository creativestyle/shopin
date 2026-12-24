import { fireEvent, render, screen } from '@testing-library/react'
import { WishlistToggleButton } from '../wishlist-toggle-button'

const toggleWishlist = jest.fn()
let isAddingToWishlist = false

jest.mock('../hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({
    toggleWishlist,
    isAddingToWishlist,
    isRemovingFromWishlist: false,
  }),
}))
jest.mock('../hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set<string>() }),
}))

const heart = () => screen.getByRole('button')

describe('WishlistToggleButton', () => {
  beforeEach(() => {
    toggleWishlist.mockReset()
    // The request stays open: the heart is saving
    toggleWishlist.mockReturnValue(new Promise(() => {}))
    isAddingToWishlist = false
  })

  it.each(['product-card', 'cart'] as const)(
    'keeps the %s heart focusable while it saves, so keyboard focus stays on it',
    (variant) => {
      isAddingToWishlist = true
      render(
        <WishlistToggleButton
          productId='product-1'
          variant={variant}
        />
      )

      expect(heart()).toHaveAttribute('aria-disabled', 'true')
      expect(heart()).toBeEnabled()
    }
  )

  it('takes one press while it saves, even before the saving state shows', () => {
    render(
      <WishlistToggleButton
        productId='product-1'
        variant='product-card'
      />
    )
    heart().focus()

    fireEvent.click(heart())
    fireEvent.click(heart())

    expect(toggleWishlist).toHaveBeenCalledTimes(1)
    expect(heart()).toHaveFocus()
  })
})

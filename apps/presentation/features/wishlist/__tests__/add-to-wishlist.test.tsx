import { fireEvent, render, screen } from '@testing-library/react'
import { AddToWishlist } from '../add-to-wishlist'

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

describe('AddToWishlist', () => {
  beforeEach(() => {
    toggleWishlist.mockReset()
    // The request stays open: the heart is saving
    toggleWishlist.mockReturnValue(new Promise(() => {}))
    isAddingToWishlist = false
  })

  it('keeps the heart focusable while it saves, so keyboard focus stays on it', () => {
    isAddingToWishlist = true
    render(<AddToWishlist productId='product-1' />)

    expect(heart()).toHaveAttribute('aria-disabled', 'true')
    expect(heart()).toBeEnabled()
  })

  it('takes one press while it saves, even before the saving state shows', () => {
    render(<AddToWishlist productId='product-1' />)
    heart().focus()

    fireEvent.click(heart())
    fireEvent.click(heart())

    expect(toggleWishlist).toHaveBeenCalledTimes(1)
    expect(heart()).toHaveFocus()
  })
})

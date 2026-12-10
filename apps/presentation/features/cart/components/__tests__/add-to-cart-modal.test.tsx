import { render, screen, within } from '@testing-library/react'
import { AddToCartModal } from '../add-to-cart-modal'

jest.mock('../../cart-use-cart', () => ({
  useCart: () => ({
    cart: { id: 'cart-1', itemCount: 1, lineItems: [] },
    refetch: jest.fn(),
    error: null,
  }),
}))

// The sheet's line items and footer are not under test here.
jest.mock('../cart-summary', () => ({ CartSummary: () => null }))
jest.mock('../show-more-products', () => ({ ShowMoreProducts: () => null }))

describe('AddToCartModal', () => {
  it('describes the sheet with the added-to-cart confirmation', () => {
    render(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
      />
    )

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'cart.addToCartModal.toastMessage'
    )
  })

  it("describes the sheet with a notice's message and the lines it names", () => {
    render(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
        notice={{
          message: 'Order added',
          notAdded: {
            message: 'Not added:',
            lines: ['Blue Shirt (no longer sold)', 'Red Shoes (out of stock)'],
          },
        }}
      />
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAccessibleDescription(
      expect.stringMatching(
        /^Order added\s*Not added:\s*Blue Shirt \(no longer sold\)\s*Red Shoes \(out of stock\)$/
      )
    )
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['Blue Shirt (no longer sold)', 'Red Shoes (out of stock)'])
    expect(
      screen.queryByText('cart.addToCartModal.toastMessage')
    ).not.toBeInTheDocument()
  })
})

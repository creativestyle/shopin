import { render, screen, waitFor, within } from '@testing-library/react'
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
            message: 'Not everything could be added:',
            lines: [
              'Blue Shirt (no longer sold)',
              'Wool Socks (maximum quantity reached in your cart)',
            ],
          },
        }}
      />
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAccessibleDescription(
      expect.stringMatching(
        /^Order added\s*Not everything could be added:\s*Blue Shirt \(no longer sold\)\s*Wool Socks \(maximum quantity reached in your cart\)$/
      )
    )
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Blue Shirt (no longer sold)',
      'Wool Socks (maximum quantity reached in your cart)',
    ])
    expect(
      screen.queryByText('cart.addToCartModal.toastMessage')
    ).not.toBeInTheDocument()
  })

  it('reports once the sheet has finished closing, not when asked to close', async () => {
    const onClosed = jest.fn()
    const { rerender } = render(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
        onClosed={onClosed}
      />
    )
    expect(onClosed).not.toHaveBeenCalled()

    rerender(
      <AddToCartModal
        open={false}
        onOpenChange={jest.fn()}
        onClosed={onClosed}
      />
    )

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(onClosed).toHaveBeenCalledTimes(1)
  })
})

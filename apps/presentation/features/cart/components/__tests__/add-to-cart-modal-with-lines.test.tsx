import { fireEvent, screen, within } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { AddToCartModal } from '../add-to-cart-modal'
import { cartWithTwoLines } from '@/test-utils/cart'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { stubObservers } from '@/test-utils/observers'
import { renderWithQueryClient } from '@/test-utils/render'

let mockCart: CartResponse = cartWithTwoLines

jest.mock('../../cart-use-cart', () => ({
  useCart: () => ({ cart: mockCart, refetch: jest.fn(), error: null }),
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
afterEach(() => {
  mockCart = cartWithTwoLines
  jest.restoreAllMocks()
})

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

  it('says so on a line above its stock only, and has no accessibility violations', async () => {
    const [shirt, mug] = cartWithTwoLines.lineItems
    // 2 of the mug in the cart and one left; the shirt within its stock
    mockCart = {
      ...cartWithTwoLines,
      lineItems: [
        { ...shirt, maxQuantity: 5 },
        { ...mug, maxQuantity: 1 },
      ],
    }
    renderWithQueryClient(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
      />
    )

    const dialog = screen.getByRole('dialog')
    const note = within(dialog).getByText('cart.item.aboveStock')
    // Newest first: the mug's line, then the shirt's
    const [mugLink] = within(dialog).getAllByRole('link', { name: /Mug/ })
    const [shirtLink] = within(dialog).getAllByRole('link', { name: /Shirt/ })
    expect(mugLink!.compareDocumentPosition(note)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(note.compareDocumentPosition(shirtLink!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    await expectNoAxeViolations(dialog)
  })

  it('hands focus to the list box when "More products" is pressed', () => {
    // jsdom has no layout: make the list taller than its box
    jest.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    Element.prototype.scrollTo = jest.fn()
    renderWithQueryClient(
      <AddToCartModal
        open
        onOpenChange={jest.fn()}
      />
    )
    const button = screen.getByRole('button', {
      name: 'cart.addToCartModal.moreProducts',
    })
    button.focus()

    fireEvent.click(button)

    expect(
      screen.getByRole('region', { name: 'common.scrollableDialogContent' })
    ).toHaveFocus()
  })
})

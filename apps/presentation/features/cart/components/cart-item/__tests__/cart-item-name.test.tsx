import { screen } from '@testing-library/react'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { CartItem } from '../cart-item'
import { CartItemCompact } from '../cart-item-compact'
import { cartWithTwoLines } from '@/test-utils/cart'
import { renderWithQueryClient } from '@/test-utils/render'

let mockLocale = 'en'
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => mockLocale,
}))
jest.mock('../../../hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: {} }),
}))
jest.mock('../cart-item-actions', () => ({ CartItemActions: () => null }))

const mug: LineItemResponse = cartWithTwoLines.lineItems[1]

describe.each([
  ['the cart page', (item: LineItemResponse) => <CartItem item={item} />],
  [
    'the mini cart',
    (item: LineItemResponse) => <CartItemCompact item={item} />,
  ],
  [
    'the checkout summary and the confirmation page',
    (item: LineItemResponse) => (
      <CartItemCompact
        item={item}
        preview
      />
    ),
  ],
])('the product name in %s', (_, line) => {
  it.each([
    ['without a product page', 'en', { productSlug: undefined }],
    [
      'with only an English slug, on a German page',
      'de',
      { slugByLocale: { 'en-US': 'mug' } },
    ],
  ])('is plain text for a line %s', (_, locale, slugs) => {
    mockLocale = locale
    renderWithQueryClient(line({ ...mug, ...slugs }))

    expect(screen.getByText('Mug')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it.each([
    ["the page's language", { 'en-US': 'mug', 'de-DE': 'tasse' }, '/p/tasse'],
    ['its one slug when it names no languages', undefined, '/p/mug'],
  ])('links by %s', (_, slugByLocale, href) => {
    mockLocale = 'de'
    renderWithQueryClient(line({ ...mug, slugByLocale }))

    expect(screen.getByRole('link', { name: 'Mug' })).toHaveAttribute(
      'href',
      href
    )
  })

  it("opens the line's own variant", () => {
    mockLocale = 'en'
    renderWithQueryClient(line({ ...mug, variantId: '7' }))

    expect(screen.getByRole('link', { name: 'Mug' })).toHaveAttribute(
      'href',
      '/p/mug?variantId=7'
    )
  })
})

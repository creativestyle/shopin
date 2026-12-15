import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import { VariantSelectorModal } from '../variant-selector-modal'

const mockHandleAddToCart = jest.fn<Promise<boolean>, [unknown]>()
jest.mock('../../hooks/use-add-to-cart', () => ({
  useAddToCart: () => ({
    handleAddToCart: mockHandleAddToCart,
    isPending: false,
  }),
}))

let mockProductPage: ProductPageResponse
// One reference across renders: the sheet fetches again when it changes
const mockFetch = jest.fn(async () => ({ json: async () => mockProductPage }))
jest.mock('@/lib/bff/core/bff-fetch-client', () => ({
  useBffFetchClient: () => ({ fetch: mockFetch }),
}))

jest.mock('next/navigation', () => ({
  __esModule: true,
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/c/shirts',
  useSearchParams: () => new URLSearchParams(),
}))

// Values show in the text, so an option's name carries its value
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    [key, ...Object.values(values ?? {})].join(' '),
}))

const variant = (
  id: string,
  color: string,
  size: string,
  availableQuantity?: number
) => ({
  id,
  attributes: [
    { name: 'color', label: 'Color', value: color },
    { name: 'size', label: 'Size', value: size },
  ],
  ...(availableQuantity !== undefined && { availableQuantity }),
})

/** A product page of Red/Blue in S/M whose variants have these stocks (Red S, Red M, Blue S, Blue M) */
function productPage(stocks: (number | undefined)[]): ProductPageResponse {
  const variants = [
    variant('1', 'Red', 'S', stocks[0]),
    variant('2', 'Red', 'M', stocks[1]),
    variant('3', 'Blue', 'S', stocks[2]),
    variant('4', 'Blue', 'M', stocks[3]),
  ]
  return {
    product: {
      id: 'product-1',
      variantId: '1',
      variants,
      configurableOptions: [
        {
          key: 'color',
          label: 'Color',
          type: 'string',
          options: [{ label: 'Red' }, { label: 'Blue' }],
        },
        {
          key: 'size',
          label: 'Size',
          type: 'string',
          options: [{ label: 'S' }, { label: 'M' }],
        },
      ],
    },
  } as unknown as ProductPageResponse
}

async function renderModal(page: ProductPageResponse) {
  mockProductPage = page
  const onOpenChange = jest.fn()
  render(
    <VariantSelectorModal
      open
      onOpenChange={onOpenChange}
      productId='product-1'
      productSlug='shirt'
      productName='Shirt'
    />
  )
  await screen.findByRole('group', { name: 'Color' })
  return {
    onOpenChange,
    addButton: () => screen.getByRole('button', { name: 'buyBox.addToBasket' }),
  }
}

describe('VariantSelectorModal stock', () => {
  beforeEach(() => mockHandleAddToCart.mockReset())

  it('says nothing about stock before every option is picked', async () => {
    const user = userEvent.setup()
    const { addButton } = await renderModal(productPage([3, 0, 3, 3]))

    await user.click(screen.getByRole('button', { name: 'Red' }))

    expect(
      screen.queryByText('buyBox.variantOutOfStock')
    ).not.toBeInTheDocument()
    expect(addButton()).not.toHaveAttribute('aria-disabled')
  })

  it('says a picked variant is out of stock, and its Add button stays focusable but adds nothing', async () => {
    const user = userEvent.setup()
    const { addButton, onOpenChange } = await renderModal(
      productPage([3, 0, 3, 3])
    )

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'optionOutOfStock M' }))

    expect(screen.getByText('buyBox.variantOutOfStock')).toBeInTheDocument()
    expect(addButton()).toHaveAttribute('aria-disabled', 'true')
    expect(addButton()).toBeEnabled()
    expect(addButton()).toHaveAccessibleDescription('buyBox.variantOutOfStock')

    act(() => addButton().focus())
    await user.keyboard('{Enter}')

    expect(mockHandleAddToCart).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('says the product is out of stock before any pick when every variant is sold out', async () => {
    const { addButton } = await renderModal(productPage([0, 0, 0, 0]))

    expect(screen.getByText('buyBox.productOutOfStock')).toBeInTheDocument()
    expect(addButton()).toHaveAttribute('aria-disabled', 'true')
    expect(addButton()).toHaveAccessibleDescription('buyBox.productOutOfStock')
  })

  it('keeps the sheet open with its picks when the add is refused', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue(false)
    const { addButton, onOpenChange } = await renderModal(
      productPage([3, 0, 3, 3])
    )

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    expect(mockHandleAddToCart).toHaveBeenCalledWith({
      productId: 'product-1',
      variantId: '1',
      quantity: 1,
    })
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'S' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('closes the sheet once the line is added', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue(true)
    const { addButton, onOpenChange } = await renderModal(
      productPage([3, 0, 3, 3])
    )

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

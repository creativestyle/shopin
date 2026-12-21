import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import { VariantSelectorModal } from '../variant-selector-modal'
import type { AddToCartOutcome } from '../../hooks/use-add-to-cart'

const mockHandleAddToCart = jest.fn<Promise<AddToCartOutcome>, [unknown]>()
let mockIsPending = false
const mockUseAddToCart = jest.fn()
jest.mock('../../hooks/use-add-to-cart', () => ({
  useAddToCart: (options: unknown) => {
    mockUseAddToCart(options)
    return { handleAddToCart: mockHandleAddToCart, isPending: mockIsPending }
  },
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
  const sheet = (open: boolean) => (
    <VariantSelectorModal
      open={open}
      onOpenChange={onOpenChange}
      productId='product-1'
      productSlug='shirt'
      productName='Shirt'
    />
  )
  const { rerender } = render(sheet(true))
  await screen.findByRole('group', { name: 'Color' })
  return {
    onOpenChange,
    /** Closes the sheet with its close button, as the shopper does, and opens it again. */
    reopen: async () => {
      await userEvent.click(screen.getByRole('button', { name: 'close' }))
      expect(onOpenChange).toHaveBeenCalledWith(false)
      rerender(sheet(false))
      rerender(sheet(true))
      await screen.findByRole('group', { name: 'Color' })
    },
    addButton: () => screen.getByRole('button', { name: 'buyBox.addToBasket' }),
  }
}

describe('VariantSelectorModal stock', () => {
  beforeEach(() => {
    mockHandleAddToCart.mockReset()
    mockFetch.mockClear()
    mockIsPending = false
  })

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

  it('says in the sheet why an add was refused, keeps its picks and reads the stock afresh', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue({
      added: false,
      message: 'Only 2 available',
      stockChanged: true,
    })
    const { addButton, onOpenChange } = await renderModal(
      productPage([3, 0, 3, 3])
    )

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    expect(mockUseAddToCart).toHaveBeenCalledWith({ showError: false })
    expect(mockHandleAddToCart).toHaveBeenCalledWith({
      productId: 'product-1',
      variantId: '1',
      quantity: 1,
    })
    expect(addButton()).toHaveAccessibleDescription('Only 2 available')
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'S' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    await user.click(screen.getByRole('button', { name: 'Blue' }))
    expect(addButton()).toHaveAccessibleDescription('')
  })

  it('keeps the stock it read after a refusal that is not about stock', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue({
      added: false,
      message: 'Failed',
      stockChanged: false,
    })
    const { addButton } = await renderModal(productPage([3, 0, 3, 3]))

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    expect(addButton()).toHaveAccessibleDescription('Failed')
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('empties the refusal while a retry is adding, so the same refusal is announced again', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValueOnce({
      added: false,
      message: 'Failed',
      stockChanged: false,
    })
    const { addButton } = await renderModal(productPage([3, 0, 3, 3]))
    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())
    expect(addButton()).toHaveAccessibleDescription('Failed')

    let refuse: (outcome: AddToCartOutcome) => void = () => {}
    mockHandleAddToCart.mockReturnValueOnce(
      new Promise((resolve) => {
        refuse = resolve
      })
    )
    await user.click(addButton())

    expect(addButton()).toHaveAccessibleDescription('')
    await act(async () =>
      refuse({ added: false, message: 'Failed', stockChanged: false })
    )
    expect(addButton()).toHaveAccessibleDescription('Failed')
  })

  it('keeps the Add button focusable while adding, and adds nothing more meanwhile', async () => {
    const user = userEvent.setup()
    await renderModal(productPage([3, 0, 3, 3]))
    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    mockIsPending = true
    await user.click(screen.getByRole('button', { name: 'S' }))

    const adding = screen.getByRole('button', { name: /buyBox\.adding/ })
    expect(adding).toBeEnabled()
    expect(adding).toHaveAttribute('aria-disabled', 'true')
    expect(adding).toHaveAttribute('aria-busy', 'true')
    adding.focus()
    await user.keyboard('{Enter}')
    expect(mockHandleAddToCart).not.toHaveBeenCalled()
  })

  it('reads the product afresh and forgets its picks when closed without an add', async () => {
    const user = userEvent.setup()
    const { reopen } = await renderModal(productPage([3, 0, 3, 3]))
    await user.click(screen.getByRole('button', { name: 'Red' }))

    await reopen()

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('drops a refusal that comes after the sheet closed', async () => {
    const user = userEvent.setup()
    let refuse: (outcome: AddToCartOutcome) => void = () => {}
    mockHandleAddToCart.mockReturnValue(
      new Promise((resolve) => {
        refuse = resolve
      })
    )
    const { addButton, reopen } = await renderModal(productPage([3, 0, 3, 3]))
    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    await reopen()
    await act(async () =>
      refuse({ added: false, message: 'Only 2 available', stockChanged: true })
    )

    expect(addButton()).toHaveAccessibleDescription('')
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('drops a product read that comes after the sheet closed', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue({
      added: false,
      message: 'Only 2 available',
      stockChanged: true,
    })
    let answer: () => void = () => {}
    const stale = productPage([3, 0, 3, 3])
    mockFetch
      .mockImplementationOnce(async () => ({ json: async () => stale }))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve({ json: async () => stale })
          })
      )
    const { addButton, reopen } = await renderModal(productPage([3, 3, 3, 3]))
    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    await reopen()
    await act(async () => answer())
    await user.click(screen.getByRole('button', { name: 'Red' }))

    expect(screen.getByRole('button', { name: 'M' })).toBeInTheDocument()
  })

  it('closes the sheet once the line is added', async () => {
    const user = userEvent.setup()
    mockHandleAddToCart.mockResolvedValue({ added: true })
    const { addButton, onOpenChange } = await renderModal(
      productPage([3, 0, 3, 3])
    )

    await user.click(screen.getByRole('button', { name: 'Red' }))
    await user.click(screen.getByRole('button', { name: 'S' }))
    await user.click(addButton())

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import { AddToCart } from '../../cart-add-to-cart'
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

const answerWith = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
})

let mockProductPage: ProductPageResponse
// One reference across renders: the sheet fetches again when it changes
const mockFetch = jest.fn(async () => answerWith(mockProductPage))
jest.mock('@/lib/bff/core/bff-fetch-client', () => ({
  useBffFetchClient: () => ({ fetch: mockFetch }),
}))

jest.mock('../../cart-add-to-cart-modal-provider', () => ({
  useAddToCartModal: () => ({ setTrigger: jest.fn() }),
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
    breadcrumb: [],
    product: {
      id: 'product-1',
      name: 'Shirt',
      slug: 'shirt',
      description: '',
      gallery: { images: [] },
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
  }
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
      .mockImplementationOnce(async () => answerWith(stale))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve(answerWith(stale))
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

describe('VariantSelectorModal when the product cannot be read', () => {
  const failed = 'buyBox.productLoadFailed'
  const refuse = (status: number) => async () => answerWith({}, status)
  const button = (name: string) => screen.getByRole('button', { name })
  const findChoice = () => screen.findByRole('group', { name: 'Color' })
  const press = (name: string) => userEvent.click(button(name))

  /** The next product read answers only when the returned function makes it fail. */
  function holdNextRead() {
    let fail: () => void = () => {}
    const read = new Promise<never>((_, reject) => {
      fail = () => reject(new Error('Failed to fetch'))
    })
    mockFetch.mockImplementationOnce(() => read)
    return () => act(async () => fail())
  }

  beforeEach(() => {
    mockFetch.mockReset()
    mockFetch.mockImplementation(async () => answerWith(mockProductPage))
    mockProductPage = productPage([3, 0, 3, 3])
    mockIsPending = false
    jest.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <AddToCart
        productId='product-1'
        productSlug='shirt'
        productName='Shirt'
        variantCount={4}
      />
    )
  })
  afterEach(() => jest.restoreAllMocks())

  it.each([
    ['503', refuse(503), failed, 1],
    ['429', refuse(429), failed, 1],
    ['no answer', () => Promise.reject(new Error('gone')), failed, 1],
    ['the wrong shape', async () => answerWith({ product: {} }), failed, 1],
    ['404', refuse(404), 'buyBox.productUnavailable', 0],
  ])(
    'on %s says why, and reads no second time by itself',
    async (_, answer, message, retries) => {
      mockFetch.mockImplementation(answer)
      await press('addToBasket')

      expect(await screen.findByText(message)).toHaveAttribute('role', 'status')
      expect(screen.queryAllByText('retry')).toHaveLength(retries)
      expect(button('buyBox.addToBasket')).toBeDisabled()
      expect(mockFetch).toHaveBeenCalledTimes(1)
    }
  )

  it('reads once on a retry, announces it again when that fails too, and reads again when reopened', async () => {
    mockFetch.mockImplementationOnce(refuse(503))
    await press('addToBasket')
    const status = await screen.findByText(failed)

    const failRetry = holdNextRead()
    await press('retry')
    expect(status).toBeEmptyDOMElement()
    expect(screen.getByText('loadingAriaLabel')).toBeInTheDocument()
    expect(screen.queryByText('retry')).not.toBeInTheDocument()
    await failRetry()
    expect(status).toHaveTextContent(failed)
    expect(mockFetch).toHaveBeenCalledTimes(2)

    await press('close')
    await press('addToBasket')
    expect(await findChoice()).toBeInTheDocument()
  })

  it('opens the choice on a retry with focus kept in the sheet, and returns it to the card on closing', async () => {
    mockFetch.mockImplementationOnce(refuse(503))
    await press('addToBasket')
    await screen.findByText(failed)
    await press('retry')
    await findChoice()
    expect(screen.getByRole('dialog')).toHaveFocus()

    await press('close')
    await waitFor(() => expect(button('addToBasket')).toHaveFocus())
  })

  it('drops a failure that comes after the sheet closed', async () => {
    const failFirst = holdNextRead()
    await press('addToBasket')
    await press('close')
    holdNextRead()
    await press('addToBasket')
    await failFirst()

    expect(screen.queryByText(failed)).not.toBeInTheDocument()
    expect(screen.getByText('loadingAriaLabel')).toBeInTheDocument()
  })

  it('keeps the refusal and the picks when the read after a stock refusal fails', async () => {
    mockHandleAddToCart.mockResolvedValue({
      added: false,
      message: 'Only 2 available',
      stockChanged: true,
    })
    await press('addToBasket')
    await findChoice()
    mockFetch.mockImplementationOnce(refuse(503))
    await press('Red')
    await press('S')
    await press('buyBox.addToBasket')

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(button('buyBox.addToBasket')).toHaveAccessibleDescription(
      'Only 2 available'
    )
    expect(button('S')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('retry')).not.toBeInTheDocument()
  })
})

import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { ProductStockResponse } from '@core/contracts/product/product-stock'
import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'
import { BuyBox } from '../buy-box'
import { PRODUCT_STOCK_STATUS_ID } from '../../product-stock'
import { ProductAddToCart } from '../../product-add-to-cart'

jest.mock('next-intl/server', () => ({
  getTranslations:
    async () => (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
}))

let returns: StoreConfigResponse['returns'] = {
  windowDays: 14,
  cost: { regularPriceInCents: 0, currency: 'EUR' },
}

jest.mock('@/features/store-config/get-store-config-server', () => ({
  getStoreConfig: async () => ({
    shippingCountries: ['DE'],
    projectCountries: ['DE'],
    returns,
  }),
}))

// The stock read when the page is viewed: resolves with `freshStock`, or fails with `freshStockError`
let freshStock: ProductStockResponse | undefined
let freshStockError = false
const mockFetch = jest.fn(async (_path: string, _init?: RequestInit) =>
  freshStockError
    ? { ok: false, status: 500, statusText: 'Error', headers: new Headers() }
    : { ok: true, json: async () => freshStock }
)
jest.mock('@/lib/bff/core/bff-fetch-client', () => ({
  useBffFetchClient: () => ({ fetch: mockFetch }),
}))

jest.mock('next/navigation', () => ({
  __esModule: true,
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/p/shirt',
  useSearchParams: () => new URLSearchParams(),
}))

// Add to cart as the page passes it: unavailable and described by the stock message
jest.mock('@/features/cart/cart-add-to-cart', () => ({
  AddToCart: ({
    outOfStock,
    describedBy,
  }: {
    outOfStock?: boolean
    describedBy?: string
  }) => (
    <button
      type='button'
      aria-disabled={outOfStock || undefined}
      aria-describedby={describedBy}
    >
      Add to cart
    </button>
  ),
}))

const baseProduct: ProductDetailsResponse = {
  id: 'product-1',
  variantId: '1',
  name: 'Shirt',
  slug: 'shirt',
  description: '',
  gallery: { images: [] },
}

async function renderBuyBox(
  product: ProductDetailsResponse,
  ctas?: React.ReactNode
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      {await BuyBox({
        product,
        locale: 'de',
        ctas,
      })}
    </QueryClientProvider>
  )
}

const priced = {
  ...baseProduct,
  price: { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 },
}
const variant = (id: string, availableQuantity?: number) => ({
  id,
  attributes: [{ name: 'size', label: 'Size', value: id }],
  ...(availableQuantity !== undefined && { availableQuantity }),
})

describe('BuyBox', () => {
  beforeEach(() => {
    freshStock = undefined
    freshStockError = false
    mockFetch.mockClear()
  })

  it('shows the price and the VAT note when the product has a price', async () => {
    await renderBuyBox({
      ...baseProduct,
      price: { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 },
    })

    expect(screen.getByText(/20,00\s€/)).toBeInTheDocument()
    expect(screen.getAllByText('buyBox.taxNote').length).toBeGreaterThan(0)
    expect(screen.queryByText('buyBox.notSoldHere')).not.toBeInTheDocument()
  })

  it('says the product is not sold in this store when it has no price', async () => {
    await renderBuyBox(baseProduct)

    expect(screen.getByText('buyBox.notSoldHere')).toBeInTheDocument()
    expect(screen.queryAllByText('buyBox.taxNote')).toHaveLength(0)
    expect(screen.queryByText(/€/)).not.toBeInTheDocument()
  })

  beforeEach(() => {
    returns = {
      windowDays: 14,
      cost: { regularPriceInCents: 0, currency: 'EUR' },
    }
  })

  it('promises no loyalty bonus', async () => {
    await renderBuyBox(baseProduct)

    expect(
      screen.getByText('buyBox.benefits.returnsPolicy {"days":14}')
    ).toBeInTheDocument()
    expect(screen.queryByText(/loyalty/i)).not.toBeInTheDocument()
  })

  it('says the shown variant is out of stock next to the CTAs, in a status region', async () => {
    await renderBuyBox(
      { ...priced, variantId: '2', variants: [variant('1'), variant('2', 0)] },
      <button type='button'>Add</button>
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'buyBox.variantOutOfStock'
    )
    expect(screen.getByRole('status')).toHaveAttribute(
      'id',
      PRODUCT_STOCK_STATUS_ID
    )
  })

  it('says the product is out of stock when every variant is sold out', async () => {
    await renderBuyBox(
      { ...priced, variants: [variant('1', 0), variant('2', 0)] },
      <button type='button'>Add</button>
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'buyBox.productOutOfStock'
    )
  })

  it('keeps the status region empty, but mounted, while the variant has stock or tracks none', async () => {
    await renderBuyBox(
      { ...priced, variants: [variant('1', 3), variant('2', 0)] },
      <button type='button'>Add</button>
    )

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('promises the return window and cost the shop config sets', async () => {
    await renderBuyBox(baseProduct)
    expect(screen.getByText('buyBox.benefits.freeReturn')).toBeInTheDocument()

    returns = {
      windowDays: 30,
      cost: { regularPriceInCents: 495, currency: 'EUR', fractionDigits: 2 },
    }
    await renderBuyBox(baseProduct)

    expect(
      screen.getByText('buyBox.benefits.returnsPolicy {"days":30}')
    ).toBeInTheDocument()
    expect(
      screen.getByText(/^buyBox\.benefits\.returnCost .*4,95\s€/)
    ).toBeInTheDocument()
  })

  it('promises no returns while they are off', async () => {
    returns = null
    await renderBuyBox(baseProduct)

    expect(screen.queryByText(/buyBox\.benefits/)).not.toBeInTheDocument()
  })

  describe('with a page cached before the last unit was ordered', () => {
    const cached = {
      ...priced,
      variants: [variant('1', 1), variant('2', 3)],
    }
    const renderWithAddToCart = (product: ProductDetailsResponse) =>
      renderBuyBox(product, <ProductAddToCart product={product} />)
    const addToCart = () => screen.getByRole('button', { name: 'Add to cart' })

    it('reads the stock uncached when the page is viewed', async () => {
      freshStock = { variants: [{ id: '1', availableQuantity: 1 }] }
      await renderWithAddToCart(cached)

      await waitFor(() => expect(mockFetch).toHaveBeenCalled())
      // One read for the stock message and Add to cart
      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [path, init] = mockFetch.mock.calls[0]!
      expect(path).toBe(
        `/product/product-1/stock?variantIds=${encodeURIComponent('1,2')}`
      )
      expect(init).toMatchObject({ cache: 'no-store' })
    })

    it('shows the cached stock until the read answers, then says the variant is sold out and makes Add to cart unavailable', async () => {
      let answer!: () => void
      mockFetch.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () =>
              resolve({
                ok: true,
                json: async () => ({
                  variants: [
                    { id: '1', availableQuantity: 0 },
                    { id: '2', availableQuantity: 3 },
                  ],
                }),
              })
          })
      )
      await renderWithAddToCart(cached)

      await waitFor(() => expect(mockFetch).toHaveBeenCalled())
      // The status region is mounted before its message changes, so the change is announced
      const status = screen.getByRole('status')
      expect(status).toBeEmptyDOMElement()
      expect(addToCart()).not.toHaveAttribute('aria-disabled')

      answer()

      await waitFor(() =>
        expect(status).toHaveTextContent('product.buyBox.variantOutOfStock')
      )
      expect(screen.getByRole('status')).toBe(status)
      expect(addToCart()).toHaveAttribute('aria-disabled', 'true')
      expect(addToCart()).toHaveAttribute(
        'aria-describedby',
        PRODUCT_STOCK_STATUS_ID
      )
    })

    it('says the product is out of stock once the read finds every variant sold out', async () => {
      freshStock = {
        variants: [
          { id: '1', availableQuantity: 0 },
          { id: '2', availableQuantity: 0 },
        ],
      }
      await renderWithAddToCart(cached)

      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent(
          'product.buyBox.productOutOfStock'
        )
      )
      expect(addToCart()).toHaveAttribute('aria-disabled', 'true')
    })

    it('makes a variant cached as sold out available again once the read finds stock', async () => {
      freshStock = {
        variants: [
          { id: '1', availableQuantity: 2 },
          { id: '2', availableQuantity: 3 },
        ],
      }
      await renderWithAddToCart({
        ...cached,
        variants: [variant('1', 0), variant('2', 3)],
      })
      expect(screen.getByRole('status')).toHaveTextContent(
        'product.buyBox.variantOutOfStock'
      )

      await waitFor(() =>
        expect(screen.getByRole('status')).toBeEmptyDOMElement()
      )
      expect(addToCart()).not.toHaveAttribute('aria-disabled')
    })

    it('keeps the cached stock when the read fails', async () => {
      freshStockError = true
      await renderWithAddToCart({
        ...cached,
        variants: [variant('1', 0), variant('2', 3)],
      })

      await waitFor(() => expect(mockFetch).toHaveBeenCalled())
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(screen.getByRole('status')).toHaveTextContent(
        'product.buyBox.variantOutOfStock'
      )
      expect(addToCart()).toHaveAttribute('aria-disabled', 'true')
    })

    it('marks an option value sold out once the read finds its variant sold out', async () => {
      freshStock = {
        variants: [
          { id: '1', availableQuantity: 1 },
          { id: '2', availableQuantity: 0 },
        ],
      }
      await renderBuyBox({
        ...cached,
        configurableOptions: [
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: '1' }, { label: '2' }],
          },
        ],
      })
      const two = screen.getByRole('button', { name: '2' })
      expect(two).not.toHaveClass('line-through')

      // Named sold out to screen readers
      await waitFor(() =>
        expect(two).toHaveAccessibleName('product.optionOutOfStock')
      )
      expect(two).toHaveClass('line-through')
    })

    it('reads nothing for a product that tracks no stock', async () => {
      await renderWithAddToCart({
        ...priced,
        variants: [variant('1'), variant('2')],
      })

      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(mockFetch).not.toHaveBeenCalled()
      expect(addToCart()).not.toHaveAttribute('aria-disabled')
    })
  })
})

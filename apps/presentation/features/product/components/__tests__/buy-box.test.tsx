import { render, screen, within } from '@testing-library/react'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'
import { BuyBox } from '../buy-box'
import { PRODUCT_STOCK_STATUS_ID } from '../../product-stock'
import { expectNoAxeViolations } from '@/test-utils/axe'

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

const baseProduct: ProductDetailsResponse = {
  id: 'product-1',
  variantId: '1',
  name: 'Shirt',
  slug: 'shirt',
  description: { nodeType: 'document' },
  gallery: { images: [] },
}

async function renderBuyBox(
  product: ProductDetailsResponse,
  ctas?: React.ReactNode
) {
  return render(
    await BuyBox({
      product,
      locale: 'de',
      ctas,
    })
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

  it('lists the quantity prices with their minimum and amount, as a named list', async () => {
    const { container } = await renderBuyBox({
      ...priced,
      price: {
        ...priced.price,
        tiers: [
          { minimumQuantity: 5, unitPriceInCents: 1800 },
          { minimumQuantity: 10, unitPriceInCents: 1650 },
        ],
      },
    })

    const list = screen.getByRole('list', { name: 'buyBox.priceTiers' })
    // Safari drops the list semantics of an unstyled list without it
    expect(list).toHaveAttribute('role', 'list')
    const [first, second, ...rest] = within(list).getAllByRole('listitem')
    expect(first).toHaveTextContent(
      /^buyBox\.priceTier \{"quantity":5,"price":"18,00\s€"\}$/
    )
    expect(second).toHaveTextContent(
      /^buyBox\.priceTier \{"quantity":10,"price":"16,50\s€"\}$/
    )
    expect(rest).toHaveLength(0)
    await expectNoAxeViolations(container)
  })

  it('shows no quantity prices for a price without tiers', async () => {
    await renderBuyBox(priced)

    expect(screen.queryByText('buyBox.priceTiers')).not.toBeInTheDocument()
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
})

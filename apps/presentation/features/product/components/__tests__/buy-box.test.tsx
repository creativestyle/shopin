import { render, screen } from '@testing-library/react'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'
import { BuyBox } from '../buy-box'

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
  description: '',
  gallery: { images: [] },
}

async function renderBuyBox(product: ProductDetailsResponse) {
  render(
    await BuyBox({
      product,
      locale: 'de',
    })
  )
}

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

  it('promises no loyalty bonus', async () => {
    await renderBuyBox(baseProduct)

    expect(
      screen.getByText('buyBox.benefits.returnsPolicy {"days":14}')
    ).toBeInTheDocument()
    expect(screen.queryByText(/loyalty/i)).not.toBeInTheDocument()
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

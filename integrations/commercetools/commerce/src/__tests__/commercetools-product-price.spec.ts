import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { fakeStores } from './fake-stores'
import { fakeTailoredSlugs, tailoringApi } from './fake-tailoring'
import { ProductService } from '..'

type Price = {
  id: string
  value: {
    centAmount: number
    currencyCode: string
    type: 'centPrecision'
    fractionDigits: number
  }
  country?: string
  discounted?: {
    value: {
      centAmount: number
      currencyCode: string
      type: 'centPrecision'
      fractionDigits: number
    }
    discount: { typeId: 'product-discount'; id: string }
  }
  tiers?: { minimumQuantity: number; value: ReturnType<typeof money> }[]
}

function money(centAmount: number, currencyCode: string) {
  return {
    centAmount,
    currencyCode,
    type: 'centPrecision' as const,
    fractionDigits: 2,
  }
}

function price(
  id: string,
  centAmount: number,
  currencyCode: string,
  country?: string,
  discountedCentAmount?: number
): Price {
  return {
    id,
    value: money(centAmount, currencyCode),
    ...(country && { country }),
    ...(discountedCentAmount !== undefined && {
      discounted: {
        value: money(discountedCentAmount, currencyCode),
        discount: { typeId: 'product-discount', id: 'discount-1' },
      },
    }),
  }
}

// Old enough that the "NEW" badge never appears, so badges hold only the discount.
const CREATED_AT = '2020-01-01T00:00:00.000Z'

function createService(
  language: string,
  variant: { price?: Price; prices?: Price[] }
) {
  const product = {
    id: 'product-1',
    createdAt: CREATED_AT,
    name: { [language]: 'Shirt' },
    slug: { [language]: 'shirt' },
    masterVariant: { id: 1, sku: 'SKU-1', ...variant },
  }
  const get = mock.fn<(request: { queryArgs: object }) => unknown>(() => ({
    execute: async () => ({ body: { results: [product] } }),
  }))
  const client = { productProjections: () => ({ get }), ...tailoringApi().api }
  const languageProvider = { getCurrentLanguage: () => language }
  const service = new ProductService(
    client as never,
    languageProvider as never,
    fakeStores(),
    fakeTailoredSlugs(client)
  )
  return { service, get }
}

describe('CommercetoolsProductService price selection', () => {
  it('asks commercetools to select the price for the store currency and country', async () => {
    const { service, get } = createService('de-DE', {
      price: price('selected', 2000, 'EUR', 'DE'),
    })

    await service.getProduct('shirt')

    assert.ok(
      calledWith(
        get,
        (request: { queryArgs?: Record<string, unknown> }) =>
          Object.keys(request).length === 1 &&
          request.queryArgs?.priceCurrency === 'EUR' &&
          request.queryArgs.priceCountry === 'DE'
      )
    )
  })

  it('uses the price commercetools selected over the prices list', async () => {
    const { service } = createService('de-DE', {
      price: price('selected', 2000, 'EUR', 'DE'),
      prices: [
        price('usd', 9900, 'USD', 'US'),
        price('eur-de', 3000, 'EUR', 'DE'),
      ],
    })

    const { product } = await service.getProduct('shirt')

    assert.deepEqual(product.price, {
      regularPriceInCents: 2000,
      currency: 'EUR',
      fractionDigits: 2,
    })
  })

  for (const [currencyCode, centAmount, fractionDigits] of [
    ['JPY', 1200, 0],
    ['KWD', 1234, 3],
  ] as const) {
    it(`passes the ${currencyCode} price's ${fractionDigits} fraction digits`, async () => {
      const selected = price('selected', centAmount, currencyCode)
      const { service } = createService('de-DE', {
        price: { ...selected, value: { ...selected.value, fractionDigits } },
      })

      const { product } = await service.getProduct('shirt')

      assert.deepEqual(product.price, {
        regularPriceInCents: centAmount,
        currency: currencyCode,
        fractionDigits,
      })
    })
  }

  for (const [currencyCode, centAmount, fractionDigits] of [
    ['EUR', 1235, 2],
    ['JPY', 1200, 0],
    // ISO 4217 gives HUF 2 digits, Intl 0
    ['HUF', 10000, 2],
  ] as const) {
    it(`shows a highPrecision ${currencyCode} price in the currency's ${fractionDigits} digits, not the precise amount's`, async () => {
      const selected = price('selected', centAmount, currencyCode)
      const { service } = createService('de-DE', {
        price: {
          ...selected,
          value: {
            ...selected.value,
            type: 'highPrecision',
            fractionDigits: 4,
          } as never,
        },
      })

      const { product } = await service.getProduct('shirt')

      assert.equal(product.price?.fractionDigits, fractionDigits)
    })
  }

  it('shows no price when commercetools selected none, even with store-currency prices in the list', async () => {
    // e.g. a customer-group price or one that starts next month: commercetools skipped it on purpose
    const { service } = createService('de-DE', {
      prices: [price('eur-de', 3000, 'EUR', 'DE'), price('eur', 4000, 'EUR')],
    })

    const { product } = await service.getProduct('shirt')

    assert.equal(product.price, undefined)
    assert.equal(product.badges, undefined)
  })

  it('shows a free product at 0, not as unavailable', async () => {
    const { service } = createService('de-DE', {
      price: price('free', 0, 'EUR', 'DE'),
    })

    const { product } = await service.getProduct('shirt')

    assert.deepEqual(product.price, {
      regularPriceInCents: 0,
      currency: 'EUR',
      fractionDigits: 2,
    })
  })

  it('shows no price when only prices in another currency exist', async () => {
    const { service } = createService('de-DE', {
      prices: [price('usd-us', 9900, 'USD', 'US'), price('usd', 9900, 'USD')],
    })

    const { product } = await service.getProduct('shirt')

    assert.equal(product.price, undefined)
    assert.equal(product.badges, undefined)
  })

  it('shows no price when the variant has no price', async () => {
    const { service } = createService('en-US', {})

    const { product } = await service.getProduct('shirt')

    assert.equal(product.price, undefined)
    assert.equal(product.badges, undefined)
  })
})

describe('CommercetoolsProductService quantity tiers', () => {
  const tiers = [
    { minimumQuantity: 10, value: money(1650, 'EUR') },
    { minimumQuantity: 5, value: money(1800, 'EUR') },
  ]

  it("lists the selected price's tiers by ascending minimum quantity, not another price's", async () => {
    const other = { minimumQuantity: 3, value: money(100, 'EUR') }
    const { service } = createService('de-DE', {
      price: { ...price('selected', 2000, 'EUR', 'DE'), tiers },
      prices: [{ ...price('eur', 3000, 'EUR'), tiers: [other] }],
    })

    const { product } = await service.getProduct('shirt')

    assert.deepEqual(product.price, {
      regularPriceInCents: 2000,
      currency: 'EUR',
      fractionDigits: 2,
      tiers: [
        { minimumQuantity: 5, unitPriceInCents: 1800 },
        { minimumQuantity: 10, unitPriceInCents: 1650 },
      ],
    })
  })

  it('lists none under a product discount, which commercetools prices instead', async () => {
    const { service } = createService('de-DE', {
      price: { ...price('selected', 2000, 'EUR', 'DE', 1500), tiers },
    })

    const { product } = await service.getProduct('shirt')

    assert.equal(product.price?.discountedPriceInCents, 1500)
    assert.equal(product.price?.tiers, undefined)
  })
})

describe('CommercetoolsProductService PDP badges', () => {
  it('takes the discount badge from the selected price, not the first listed one', async () => {
    const { service } = createService('de-DE', {
      price: price('selected', 2000, 'EUR', 'DE', 1500),
      prices: [
        price('usd', 10000, 'USD', 'US', 5000),
        price('eur-de', 2000, 'EUR', 'DE', 1500),
      ],
    })

    const { product } = await service.getProduct('shirt')

    assert.deepEqual(product.price, {
      regularPriceInCents: 2000,
      discountedPriceInCents: 1500,
      currency: 'EUR',
      fractionDigits: 2,
    })
    assert.deepEqual(product.badges, [{ variant: 'red', text: '-25%' }])
  })

  it('shows no discount badge when commercetools selected no price', async () => {
    const { service } = createService('de-DE', {
      prices: [price('eur-de', 2000, 'EUR', 'DE', 1500)],
    })

    const { product } = await service.getProduct('shirt')

    assert.equal(product.price, undefined)
    assert.equal(product.badges, undefined)
  })
})

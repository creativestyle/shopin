/**
 * @jest-environment node
 */
const createBffFetchServer = jest.fn(async (_opts: unknown) => ({}))
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: (opts: unknown) => createBffFetchServer(opts),
}))
const getProductPage = jest.fn()
jest.mock('../lib/product-service', () => ({
  ProductService: jest.fn(() => ({ getProductPage })),
}))

import { getProductSlugsByLocale } from '../get-product-slugs-by-locale'

describe('getProductSlugsByLocale', () => {
  beforeEach(() => jest.clearAllMocks())

  it("reads the product uncached in the slug's locale: its slug per locale", async () => {
    getProductPage.mockResolvedValue({
      product: { slugByLocale: { 'en-US': 'shirt', 'de-DE': 'hemd' } },
    })

    expect(await getProductSlugsByLocale('hemd', 'de-DE')).toEqual({
      'en-US': 'shirt',
      'de-DE': 'hemd',
    })
    // The URL prefix createBffFetchServer takes
    expect(createBffFetchServer).toHaveBeenCalledWith({ locale: 'de' })
    expect(getProductPage).toHaveBeenCalledWith('hemd', { cache: 'no-store' })
  })

  it('answers the given slug for a product with no slug per locale (the mock)', async () => {
    getProductPage.mockResolvedValue({ product: {} })

    expect(await getProductSlugsByLocale('shirt', 'en-US')).toEqual({
      'en-US': 'shirt',
    })
  })
})

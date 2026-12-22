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

import {
  getProductSlugsByLocale,
  sentSlugsByLocale,
} from '../get-product-slugs-by-locale'

describe('sentSlugsByLocale', () => {
  it('gives every shop locale the slug sent for it, else the given slug', () => {
    expect(sentSlugsByLocale('mug', { 'en-US': 'mug' })).toEqual({
      'en-US': ['mug'],
      'de-DE': ['mug'],
    })
    expect(
      sentSlugsByLocale('hemd', { 'en-US': 'shirt', 'de-DE': 'hemd' })
    ).toEqual({ 'en-US': ['shirt'], 'de-DE': ['hemd'] })
  })
})

describe('getProductSlugsByLocale', () => {
  beforeEach(() => jest.clearAllMocks())

  it("reads the product uncached in the slug's locale and adds its own slug per locale to the sent ones", async () => {
    getProductPage.mockResolvedValue({
      product: {
        slugByLocale: { 'en-US': 'shirt', 'de-DE': 'hemd-tailored' },
      },
    })

    expect(
      await getProductSlugsByLocale('hemd', 'de-DE', {
        'en-US': 'shirt',
        'de-DE': 'hemd',
      })
    ).toEqual({ 'en-US': ['shirt'], 'de-DE': ['hemd', 'hemd-tailored'] })
    // The URL prefix createBffFetchServer takes
    expect(createBffFetchServer).toHaveBeenCalledWith({ locale: 'de' })
    expect(getProductPage).toHaveBeenCalledWith('hemd', { cache: 'no-store' })
  })

  it('keeps the given slug for a locale the product has no slug in (the mock)', async () => {
    getProductPage.mockResolvedValue({ product: {} })

    expect(await getProductSlugsByLocale('shirt', 'en-US')).toEqual({
      'en-US': ['shirt'],
      'de-DE': ['shirt'],
    })
  })

  it('throws when the product cannot be read', async () => {
    getProductPage.mockRejectedValue(new Error('404 Not Found'))

    await expect(getProductSlugsByLocale('shirt', 'en-US')).rejects.toThrow(
      '404'
    )
  })
})

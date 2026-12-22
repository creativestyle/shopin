/**
 * @jest-environment node
 */
/**
 * POST /api/revalidate/products is the BFF's call after an order: it expires the cached product pages of the ordered
 * products in every locale (the slugs the BFF sent per locale, and each product's own slugs read from the BFF,
 * uncached), so a page opened after an order never shows stock from before it. Served only with
 * STOREFRONT_REVALIDATE_SECRET, to a caller that has it.
 */
import { NextRequest } from 'next/server'

const revalidateTag = jest.fn()
jest.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
}))
const getProductSlugsByLocale = jest.fn()
jest.mock('@/features/product/get-product-slugs-by-locale', () => ({
  ...jest.requireActual('@/features/product/get-product-slugs-by-locale'),
  getProductSlugsByLocale: (...args: unknown[]) =>
    getProductSlugsByLocale(...args),
}))
jest.mock('@/lib/logger', () => ({ logger: { warn: jest.fn() } }))

import { POST } from '../route'

const SECRET = 'shared-secret'

function post(body: unknown, authorization = `Bearer ${SECRET}`) {
  return POST(
    new NextRequest('https://shop.example/api/revalidate/products', {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}
const shirt = { products: [{ slugByLocale: { 'en-US': 'shirt' } }] }
const expired = () => revalidateTag.mock.calls.map(([tag]) => tag).sort()

describe('POST /api/revalidate/products', () => {
  const original = process.env.STOREFRONT_REVALIDATE_SECRET
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.STOREFRONT_REVALIDATE_SECRET = SECRET
  })
  afterAll(() => {
    process.env.STOREFRONT_REVALIDATE_SECRET = original
  })

  it("expires each product's sent slugs and its own slugs in every locale, read uncached by each sent slug", async () => {
    getProductSlugsByLocale.mockImplementation(
      async (slug: string, locale: string) =>
        locale === 'en-US'
          ? { 'en-US': [slug, 'shirt-tailored'], 'de-DE': ['hemd'] }
          : { 'en-US': ['shirt'], 'de-DE': [slug, 'hemd-tailored'] }
    )

    const response = await post({
      products: [{ slugByLocale: { 'en-US': 'shirt', 'de-DE': 'hemd' } }],
    })

    expect(response.status).toBe(204)
    expect(getProductSlugsByLocale).toHaveBeenCalledWith('shirt', 'en-US', {
      'en-US': 'shirt',
      'de-DE': 'hemd',
    })
    expect(getProductSlugsByLocale).toHaveBeenCalledWith('hemd', 'de-DE', {
      'en-US': 'shirt',
      'de-DE': 'hemd',
    })
    expect(expired()).toEqual([
      'product-page:de-DE:hemd',
      'product-page:de-DE:hemd-tailored',
      'product-page:en-US:shirt',
      'product-page:en-US:shirt-tailored',
    ])
    expect(revalidateTag).toHaveBeenCalledWith(expect.any(String), {
      expire: 0,
    })
  })

  it('expires a slug sent for one locale in every locale, as a locale without its own slug keeps it', async () => {
    getProductSlugsByLocale.mockRejectedValue(
      new Error('404 Not Found (BFF GET /product/slug/mug/page)')
    )

    const response = await post({
      products: [{ slugByLocale: { 'en-US': 'mug' } }],
    })

    expect(response.status).toBe(204)
    expect(expired()).toEqual([
      'product-page:de-DE:mug',
      'product-page:en-US:mug',
    ])
  })

  it("expires the sent slugs of a product gone from one locale's store, and answers 204", async () => {
    getProductSlugsByLocale.mockImplementation(
      async (slug: string, locale: string) => {
        if (locale === 'en-US') {
          throw new Error('404 Not Found (BFF GET /product/slug/mug/page)')
        }
        return { 'en-US': ['mug'], 'de-DE': [slug, 'tasse-tailored'] }
      }
    )

    const response = await post({
      products: [{ slugByLocale: { 'en-US': 'mug', 'de-DE': 'tasse' } }],
    })

    expect(response.status).toBe(204)
    expect(expired()).toEqual([
      'product-page:de-DE:tasse',
      'product-page:de-DE:tasse-tailored',
      'product-page:en-US:mug',
    ])
  })

  it.each([
    [
      'a server error',
      new Error('503 Service Unavailable (BFF GET /product/slug/mug/page)'),
    ],
    ['a timeout', new Error('The operation was aborted due to timeout')],
  ])(
    'still expires the sent slugs when a read fails with %s, then answers 503 so the BFF tries again',
    async (_, error) => {
      getProductSlugsByLocale.mockImplementation(async (slug: string) => {
        if (slug === 'mug') {
          throw error
        }
        return { 'en-US': ['shirt', 'shirt-tailored'], 'de-DE': ['shirt'] }
      })

      const response = await post({
        products: [
          { slugByLocale: { 'en-US': 'mug' } },
          { slugByLocale: { 'en-US': 'shirt' } },
        ],
      })

      expect(response.status).toBe(503)
      expect(expired()).toEqual([
        'product-page:de-DE:mug',
        'product-page:de-DE:shirt',
        'product-page:en-US:mug',
        'product-page:en-US:shirt',
        'product-page:en-US:shirt-tailored',
      ])
    }
  )

  it('is not served without the secret', async () => {
    delete process.env.STOREFRONT_REVALIDATE_SECRET

    expect((await post(shirt)).status).toBe(404)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it.each([
    ['another secret', 'Bearer guessed'],
    ['no secret', ''],
  ])('refuses a caller with %s', async (_, authorization) => {
    const response = await post(shirt, authorization)

    expect(response.status).toBe(401)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it.each([
    ['no products', { products: [] }],
    ['a product without slugs', { products: [{ slugByLocale: {} }] }],
    [
      'a locale the shop does not serve',
      { products: [{ slugByLocale: { 'fr-FR': 'chemise' } }] },
    ],
    ['an empty slug', { products: [{ slugByLocale: { 'en-US': '' } }] }],
    [
      'more than 100 products',
      { products: Array(101).fill({ slugByLocale: { 'en-US': 'a' } }) },
    ],
    ['the former body', { locale: 'en-US', slugs: ['shirt'] }],
  ])('refuses a body with %s', async (_, body) => {
    expect((await post(body)).status).toBe(400)
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})

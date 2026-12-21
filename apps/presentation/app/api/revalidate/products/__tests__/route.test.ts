/**
 * @jest-environment node
 */
/**
 * POST /api/revalidate/products is the BFF's call after an order: it expires the cached product pages of the ordered
 * products in every locale (their slugs per locale read from the BFF, uncached), so a page opened after an order never
 * shows stock from before it. Served only with STOREFRONT_REVALIDATE_SECRET, to a caller that has it.
 */
import { NextRequest } from 'next/server'

const revalidateTag = jest.fn()
jest.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
}))
const getProductSlugsByLocale = jest.fn()
jest.mock('@/features/product/get-product-slugs-by-locale', () => ({
  getProductSlugsByLocale: (slug: string, locale: string) =>
    getProductSlugsByLocale(slug, locale),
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

  it("expires each product's page in every locale, read uncached in the order's locale", async () => {
    getProductSlugsByLocale.mockImplementation(async (slug: string) =>
      slug === 'shirt'
        ? { 'en-US': 'shirt', 'de-DE': 'hemd' }
        : { 'en-US': 'mug', 'de-DE': 'tasse' }
    )

    const response = await post({ locale: 'en-US', slugs: ['shirt', 'mug'] })

    expect(response.status).toBe(204)
    expect(getProductSlugsByLocale).toHaveBeenCalledWith('shirt', 'en-US')
    expect(expired()).toEqual([
      'product-page:de-DE:hemd',
      'product-page:de-DE:tasse',
      'product-page:en-US:mug',
      'product-page:en-US:shirt',
    ])
    expect(revalidateTag).toHaveBeenCalledWith(expect.any(String), {
      expire: 0,
    })
  })

  it('still expires the page in the given locale when the product cannot be read', async () => {
    getProductSlugsByLocale.mockRejectedValue(new Error('404'))

    const response = await post({ locale: 'de-DE', slugs: ['hemd'] })

    expect(response.status).toBe(204)
    expect(expired()).toEqual(['product-page:de-DE:hemd'])
  })

  it('is not served without the secret', async () => {
    delete process.env.STOREFRONT_REVALIDATE_SECRET

    expect((await post({ locale: 'en-US', slugs: ['shirt'] })).status).toBe(404)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it.each([
    ['another secret', 'Bearer guessed'],
    ['no secret', ''],
  ])('refuses a caller with %s', async (_, authorization) => {
    const response = await post(
      { locale: 'en-US', slugs: ['shirt'] },
      authorization
    )

    expect(response.status).toBe(401)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it.each([
    ['no slugs', { locale: 'en-US', slugs: [] }],
    ['no locale', { slugs: ['shirt'] }],
    ['more than 100 slugs', { locale: 'en-US', slugs: Array(101).fill('a') }],
  ])('refuses a body with %s', async (_, body) => {
    expect((await post(body)).status).toBe(400)
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})

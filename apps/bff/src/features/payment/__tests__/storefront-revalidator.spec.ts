import { Logger } from '@nestjs/common'
import { StorefrontRevalidator } from '../storefront-revalidator'

const order = {
  id: 'order-1',
  lineItems: [
    { productId: 'p-shirt', productSlug: 'shirt' },
    { productId: 'p-mug', productSlug: 'mug' },
    { productId: 'p-shirt', productSlug: 'shirt' },
    { productId: 'p-none' },
  ],
} as never

function createRevalidator(env: Record<string, string | undefined> = {}) {
  const config = {
    STOREFRONT_REVALIDATE_SECRET: 'secret',
    FRONTEND_URL: 'https://shop.example',
    ...env,
  }
  return new StorefrontRevalidator(
    { getCurrentLanguage: () => 'de-DE' } as never,
    { get: (key: keyof typeof config) => config[key] } as never
  )
}

describe('StorefrontRevalidator', () => {
  const tries = StorefrontRevalidator.TRIES_MS
  let fetch: jest.SpyInstance
  beforeEach(() => {
    StorefrontRevalidator.TRIES_MS = [0, 0, 0]
    fetch = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }))
  })
  afterEach(() => {
    StorefrontRevalidator.TRIES_MS = tries
    jest.restoreAllMocks()
  })

  it("posts each product once, by its slug in the request's language when its line has none per locale, with the shared secret", async () => {
    await createRevalidator().productsOrdered(order)

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as [
      URL,
      { method: string; headers: object; body: string },
    ]
    expect(url.toString()).toBe('https://shop.example/api/revalidate/products')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ authorization: 'Bearer secret' })
    expect(JSON.parse(init.body)).toEqual({
      products: [
        { slugByLocale: { 'de-DE': 'shirt' } },
        { slugByLocale: { 'de-DE': 'mug' } },
      ],
    })
  })

  it("posts a line's slug in every shop locale, whatever the request's language", async () => {
    await createRevalidator().productsOrdered({
      id: 'order-3',
      lineItems: [
        {
          productId: 'p-shirt',
          productSlug: 'hemd',
          slugByLocale: {
            'en-US': 'shirt',
            'de-DE': 'hemd',
            'fr-FR': 'chemise',
          },
        },
        // Sold in one store only: no slug in the request's language
        {
          productId: 'p-mug',
          productSlug: 'tasse',
          slugByLocale: { 'en-US': 'mug' },
        },
        // Only languages the shop does not serve
        {
          productId: 'p-cap',
          productSlug: 'kappe',
          slugByLocale: { 'fr-FR': 'casquette' },
        },
      ],
    } as never)

    const [, init] = fetch.mock.calls[0] as [URL, { body: string }]
    expect(JSON.parse(init.body)).toEqual({
      products: [
        { slugByLocale: { 'en-US': 'shirt', 'de-DE': 'hemd' } },
        { slugByLocale: { 'en-US': 'mug' } },
        { slugByLocale: { 'de-DE': 'kappe' } },
      ],
    })
  })

  it('posts at most 100 products', async () => {
    await createRevalidator().productsOrdered({
      id: 'order-4',
      lineItems: Array.from({ length: 101 }, (_, i) => ({
        productId: `p-${i}`,
        productSlug: `slug-${i}`,
      })),
    } as never)

    const [, init] = fetch.mock.calls[0] as [URL, { body: string }]
    expect(JSON.parse(init.body).products).toHaveLength(100)
  })

  it('tries again after a server error or no answer, then stops at success', async () => {
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))

    await createRevalidator().productsOrdered(order)

    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('logs and gives up after three failed tries, without throwing', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn')
    fetch.mockResolvedValue(new Response(null, { status: 502 }))

    await expect(
      createRevalidator().productsOrdered(order)
    ).resolves.toBeUndefined()

    expect(fetch).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', failure: 'HTTP 502' }),
      expect.any(String)
    )
  })

  it('does not try again after a refusal for good (401)', async () => {
    fetch.mockResolvedValue(new Response(null, { status: 401 }))

    await createRevalidator().productsOrdered(order)

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['no secret', { STOREFRONT_REVALIDATE_SECRET: undefined }],
    ['no storefront URL', { FRONTEND_URL: undefined }],
  ])('calls nothing with %s', async (_, env) => {
    await createRevalidator(env).productsOrdered(order)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('calls nothing for an order whose lines name no slug', async () => {
    await createRevalidator().productsOrdered({
      id: 'order-2',
      lineItems: [{ productId: 'p-1' }],
    } as never)

    expect(fetch).not.toHaveBeenCalled()
  })
})

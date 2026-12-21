import { Logger } from '@nestjs/common'
import { StorefrontRevalidator } from '../storefront-revalidator'

const order = {
  id: 'order-1',
  lineItems: [
    { productSlug: 'shirt' },
    { productSlug: 'mug' },
    { productSlug: 'shirt' },
    {},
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

  it("posts the order's slugs once each, in the request's language, with the shared secret", async () => {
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
      locale: 'de-DE',
      slugs: ['shirt', 'mug'],
    })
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
      lineItems: [{}],
    } as never)

    expect(fetch).not.toHaveBeenCalled()
  })
})

/**
 * @jest-environment node
 */

// The store is the language's: a cached BFF read must not serve one store's assortment to another
jest.mock('next-intl/server', () => ({ getLocale: jest.fn() }))
jest.mock('../core/bff-utils-server', () => ({
  getBffServerUrl: async () => 'http://bff-internal',
}))
jest.mock('@/lib/logger', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/lib/request-context/variant', () => ({
  getRequestVariant: () => undefined,
}))

import { IncrementalCache } from 'next/dist/server/lib/incremental-cache'
import { getProductPage } from '@/features/product/get-product-page'
import { getProductCollectionPage } from '@/features/productCollection/get-product-collection-page'

const getLocale = jest.requireMock('next-intl/server').getLocale as jest.Mock

/** The key Next's fetch cache files the request under, as its patched fetch computes it. */
function nextFetchCacheKey(url: string, init: RequestInit): Promise<string> {
  return IncrementalCache.prototype.generateCacheKey.call(
    { fetchCacheKeyPrefix: '' } as IncrementalCache,
    url,
    { ...init }
  )
}

/** The url and init of the one BFF request `read` sends in `locale`; the request itself fails. */
async function sentRequest(
  locale: string,
  read: () => Promise<unknown>
): Promise<[string, RequestInit]> {
  getLocale.mockResolvedValue(locale)
  const fetchSpy = jest
    .spyOn(global, 'fetch')
    .mockRejectedValue(new Error('not sent'))
  await read().catch(() => undefined)
  expect(fetchSpy).toHaveBeenCalledTimes(1)
  const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit]
  fetchSpy.mockRestore()
  return [url, init]
}

describe('BFF reads are cached per store', () => {
  it.each([
    ['product page', () => getProductPage('some-product')],
    ['category listing', () => getProductCollectionPage('some-category')],
  ])(
    'the %s read is cached by Next with a key that differs per language',
    async (_name, read) => {
      const [enUrl, enInit] = await sentRequest('en', read)
      const [deUrl, deInit] = await sentRequest('de', read)

      // Same URL, so only the language header keeps the stores apart
      expect(deUrl).toBe(enUrl)
      expect(enInit).toMatchObject({ next: { revalidate: expect.any(Number) } })
      expect(await nextFetchCacheKey(deUrl, deInit)).not.toBe(
        await nextFetchCacheKey(enUrl, enInit)
      )
    }
  )
})

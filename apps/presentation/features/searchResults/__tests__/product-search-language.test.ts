/**
 * @jest-environment node
 */

import { bffFetch } from '@/lib/bff/core/bff-fetch'
import { ProductSearchBffService } from '../lib/product-search-service'

/** The url and init of the search request sent in `locale`; the request itself fails. */
async function sentSearch(locale: string): Promise<[string, RequestInit]> {
  const fetchSpy = jest
    .spyOn(global, 'fetch')
    .mockRejectedValue(new Error('not sent'))
  const service = new ProductSearchBffService({
    fetch: (path: string, init?: RequestInit) =>
      bffFetch('http://bff', path, init, locale),
  })
  await service.searchProducts({ query: 'shirt' }).catch(() => undefined)
  const [{ url }, init] = fetchSpy.mock.calls[0] as [Request, RequestInit]
  fetchSpy.mockRestore()
  return [url, init]
}

// The store is the language's; the search read runs in the browser, outside Next's fetch cache
describe('product search read', () => {
  it('is not cached by Next and sends the language of its store', async () => {
    const [enUrl, enInit] = await sentSearch('en')
    const [deUrl, deInit] = await sentSearch('de')

    expect(deUrl).toBe(enUrl)
    expect(enInit).not.toHaveProperty('next')
    expect(deInit.headers).not.toEqual(enInit.headers)
  })
})

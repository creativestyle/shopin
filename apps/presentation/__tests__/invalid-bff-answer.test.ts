/**
 * @jest-environment node
 */
import { ZodError } from 'zod'
import { setDegradedMarker } from '@core/logger-config/request-record'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { getContentPage } from '@/features/content/get-content-page'
import { getProductPage } from '@/features/product/get-product-page'
import { getProductCollectionPage } from '@/features/productCollection/get-product-collection-page'

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  cache: <T>(fn: T) => fn,
}))
jest.mock('next-intl/server', () => ({ getLocale: async () => 'en' }))
jest.mock('@/lib/bff/core/bff-fetch-server')

const fetch = jest.fn(async () => Response.json({ not: 'the page' }))
const degraded = jest.fn()

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createBffFetchServer).mockResolvedValue({ fetch })
  setDegradedMarker(degraded)
})

describe.each([
  ['product', getProductPage],
  ['category', getProductCollectionPage],
  ['content', getContentPage],
])('%s page', (_, load) => {
  it('counts as degraded when the BFF answer fails its schema', async () => {
    await expect(load('shirt')).rejects.toThrow(ZodError)
    expect(fetch).toHaveBeenCalled()
    expect(degraded).toHaveBeenCalledTimes(1)
  })

  it("does not count the visitor's invalid slug", async () => {
    await expect(load('')).rejects.toThrow(ZodError)
    expect(fetch).not.toHaveBeenCalled()
    expect(degraded).not.toHaveBeenCalled()
  })
})

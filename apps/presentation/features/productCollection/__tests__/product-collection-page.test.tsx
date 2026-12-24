import { setDegradedMarker } from '@core/logger-config/request-record'
import { ProductCollectionPage } from '../product-collection-page'
import { getProductCollectionPage } from '../get-product-collection-page'

jest.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}))
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found page')
  },
}))
jest.mock('../get-product-collection-page', () => ({
  getProductCollectionPage: jest.fn(),
}))

describe('ProductCollectionPage that cannot load its data', () => {
  const degraded = jest.fn()
  const answer = (error: string) => {
    jest.mocked(getProductCollectionPage).mockRejectedValue(new Error(error))
    return ProductCollectionPage({
      slug: 'shirts',
      locale: 'en-US',
      page: 1,
      sort: 'newest',
    })
  }
  beforeEach(() => {
    degraded.mockClear()
    setDegradedMarker(degraded)
  })

  it.each([
    ['503 Service Unavailable', 1],
    ['400 Bad Request', 0],
  ])('answers a %s with a page, marked %i time(s)', async (error, marks) => {
    await answer(error)
    expect(degraded).toHaveBeenCalledTimes(marks)
  })

  it('answers a 404 with the not-found page, not marked', async () => {
    await expect(answer('404 Not Found')).rejects.toThrow('not found page')
    expect(degraded).not.toHaveBeenCalled()
  })
})

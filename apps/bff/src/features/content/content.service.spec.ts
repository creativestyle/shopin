import { Logger } from '@nestjs/common'
import {
  MAX_PARALLEL_CALLS,
  PRODUCT_CAROUSEL_PAGE_SIZE,
} from '@config/constants'
import { ContentService } from './content.service'

const settle = () => new Promise((resolve) => setImmediate(resolve))

const carousel = (categorySlug?: string) => ({
  type: 'productCarousel' as const,
  categorySlug,
})

const card = (id: string) => ({ id, name: id, slug: id })

function createService(
  components: object[],
  getProductCollectionPage: jest.Mock
) {
  const page = { title: 'Home', components }
  return new ContentService(
    {
      getServices: () => ({ pageService: { getPage: async () => page } }),
    } as never,
    { getProductCollectionPage } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  )
}

describe('ContentService.getContentPage carousels', () => {
  afterEach(() => jest.restoreAllMocks())

  it('fills each carousel with the first products of its category, in the order of the page', async () => {
    const listing = jest.fn(async (slug: string) => ({
      productList: [card(`${slug}-1`)],
    }))
    const text = { type: 'text', text: 'Hello' }

    const { components } = await createService(
      [carousel('shirts'), text, carousel(' shoes ')],
      listing
    ).getContentPage('home', false)

    expect(components).toEqual([
      { ...carousel('shirts'), products: [card('shirts-1')] },
      text,
      { ...carousel(' shoes '), products: [card('shoes-1')] },
    ])
    expect(listing.mock.calls).toEqual([
      ['shirts', 1, PRODUCT_CAROUSEL_PAGE_SIZE],
      ['shoes', 1, PRODUCT_CAROUSEL_PAGE_SIZE],
    ])
  })

  it('serves the page with an empty carousel when its listing fails or it names no category', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const failure = new Error('listing failed')
    const listing = jest.fn(async (slug: string) => {
      if (slug === 'gone') {
        throw failure
      }
      return { productList: [card('p1')] }
    })

    const { components } = await createService(
      [carousel('gone'), carousel(), carousel('shirts')],
      listing
    ).getContentPage('home', false)

    expect(components).toEqual([
      { ...carousel('gone'), products: [] },
      { ...carousel(), products: [] },
      { ...carousel('shirts'), products: [card('p1')] },
    ])
    expect(listing).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(
      { err: failure, categorySlug: 'gone' },
      expect.any(String)
    )
  })

  it('never has more calls in flight than the cap, counting two per listing', async () => {
    const waiting: (() => void)[] = []
    let calls = 0
    let most = 0
    const listing = jest.fn(async () => {
      calls += 2
      most = Math.max(most, calls)
      await new Promise<void>((resolve) => waiting.push(resolve))
      calls -= 2
      return { productList: [] }
    })
    const slugs = Array.from(
      { length: MAX_PARALLEL_CALLS * 2 },
      (_, i) => `category-${i}`
    )

    const page = createService(slugs.map(carousel), listing).getContentPage(
      'home',
      false
    )
    await settle()
    while (waiting.length > 0) {
      waiting.shift()!()
      await settle()
    }

    expect((await page).components).toHaveLength(slugs.length)
    expect(listing).toHaveBeenCalledTimes(slugs.length)
    expect(most).toBe(MAX_PARALLEL_CALLS)
  })
})

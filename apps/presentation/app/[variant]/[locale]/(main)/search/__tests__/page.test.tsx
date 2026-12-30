/**
 * @jest-environment node
 */
import type { ReactElement } from 'react'
import { MAX_SEARCH_QUERY_LENGTH, SORT_OPTIONS } from '@config/constants'

jest.mock('next-intl/server', () => ({
  getTranslations: (namespace: string) =>
    Promise.resolve((key: string, values?: Record<string, unknown>) =>
      [`${namespace}.${key}`, ...Object.values(values ?? {})].join(' ')
    ),
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('@/features/searchResults/search-results-page', () => ({
  SearchResultsPage: () => null,
}))

import Page, { generateMetadata } from '../page'

type Search = Record<string, string | string[]>

const routeProps = (search: Search) => ({
  params: Promise.resolve({ variant: '~d', locale: 'en' }),
  searchParams: Promise.resolve(search),
})

async function pageProps(search: Search) {
  const element = (await Page(routeProps(search))) as ReactElement<{
    query: string
    listing: { sort: string; page: number }
  }>
  return element.props
}

describe('search route', () => {
  it('searches the trimmed term of q', async () => {
    expect((await pageProps({ q: '  steel bike ' })).query).toBe('steel bike')
  })

  it('searches nothing for a missing or repeated q', async () => {
    expect((await pageProps({})).query).toBe('')
    expect((await pageProps({ q: ['bike', 'shirt'] })).query).toBe('')
  })

  it('lists by best match when the URL names no sort, and by any sort a search offers', async () => {
    expect((await pageProps({ q: 'bike' })).listing.sort).toBe(
      SORT_OPTIONS.BEST_MATCH
    )
    expect(
      (await pageProps({ q: 'bike', sort: SORT_OPTIONS.PRICE_DESC })).listing
        .sort
    ).toBe(SORT_OPTIONS.PRICE_DESC)
  })

  it('reads the page and the filters from the URL', async () => {
    const { listing } = await pageProps({
      q: 'bike',
      page: '3',
      filters: '{"color":["red"]}',
      saleOnly: 'true',
      priceMin: '1000',
    })
    expect(listing).toEqual(
      expect.objectContaining({
        page: 3,
        filters: { color: ['red'] },
        saleOnly: true,
        priceMin: 1000,
      })
    )
  })
})

describe('search route metadata', () => {
  it('titles the page with the term and keeps it out of search engines, its links followed', async () => {
    await expect(
      generateMetadata(routeProps({ q: ' steel bike ' }))
    ).resolves.toEqual({
      title: 'searchResults.metaTitle steel bike',
      robots: 'noindex, follow',
    })
  })

  it.each([
    ['no term', {}],
    [
      'a term over the allowed length',
      { q: 'a'.repeat(MAX_SEARCH_QUERY_LENGTH + 1) },
    ],
  ])('titles the page as the search for %s', async (_case, search) => {
    await expect(generateMetadata(routeProps(search))).resolves.toEqual({
      title: 'searchResults.breadcrumb',
      robots: 'noindex, follow',
    })
  })
})

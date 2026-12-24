/**
 * @jest-environment node
 */

const mockGetContentPage = jest.fn()
const mockFindLocalizedContentSlug = jest.fn()
const mockRedirect = jest.fn(
  ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`NEXT_REDIRECT:${locale}:${href}`)
  }
)

jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(({ locale, namespace }) =>
    Promise.resolve((key: string) => `${locale}.${namespace}.${key}`)
  ),
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('@/lib/request-context/site', () => ({
  tryGetSiteBaseUrl: () => undefined,
}))
jest.mock('@/lib/navigation', () => ({
  redirect: (args: { href: string; locale: string }) => mockRedirect(args),
}))
jest.mock('@/features/content/content-page', () => ({
  ContentPage: () => null,
}))
jest.mock('@/features/content/get-content-page', () => ({
  getContentPage: (slug: string) => mockGetContentPage(slug),
}))
jest.mock('@/features/content/find-localized-content-slug', () => ({
  findLocalizedContentSlug: (slug: string, locale: string) =>
    mockFindLocalizedContentSlug(slug, locale),
}))

import { setDegradedMarker } from '@core/logger-config/request-record'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import Page, { generateMetadata } from '../page'

function renderPage(
  page: string[],
  search: Record<string, string | string[]> = {}
) {
  return Page({
    params: Promise.resolve({ variant: '~d', locale: 'de', page }),
    searchParams: Promise.resolve(search),
  })
}

describe('CMS catch-all page', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('renders a page found in the active locale', async () => {
    mockGetContentPage.mockResolvedValue({ slug: 'ueber-uns' })
    await expect(renderPage(['ueber-uns'])).resolves.toBeTruthy()
    expect(mockFindLocalizedContentSlug).not.toHaveBeenCalled()
  })

  it("redirects another locale's slug to the active locale's slug", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    await expect(renderPage(['about'])).rejects.toThrow(
      'NEXT_REDIRECT:de:/ueber-uns'
    )
    expect(mockFindLocalizedContentSlug).toHaveBeenCalledWith('about', 'de')
  })

  it('keeps the query string on the redirect', async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    await expect(
      renderPage(['about'], { utm_source: 'news', tag: ['a', 'b'] })
    ).rejects.toThrow('NEXT_REDIRECT:de:/ueber-uns?utm_source=news&tag=a&tag=b')
  })

  it("redirects another locale's homepage slug to the locale root", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('startseite')
    await expect(renderPage(['homepage'])).rejects.toThrow(
      /^NEXT_REDIRECT:de:\/$/
    )
  })

  it('404s when no locale has the slug', async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue(null)
    await expect(renderPage(['does-not-exist'])).rejects.toThrow(
      'NEXT_NOT_FOUND'
    )
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it('404s without a cross-locale lookup while the BFF is unreachable', async () => {
    mockGetContentPage.mockRejectedValue(
      new BffUnreachableError('http://bff', 'ECONNREFUSED')
    )
    await expect(renderPage(['about'])).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockFindLocalizedContentSlug).not.toHaveBeenCalled()
  })

  it.each([
    [new BffUnreachableError('http://bff', 'ECONNREFUSED'), 1],
    [new Error('503 Service Unavailable'), 1],
    [new Error('404 Not Found'), 0],
  ])('answers "%s" with a 404, marked %i time(s)', async (error, marks) => {
    const degraded = jest.fn()
    setDegradedMarker(degraded)
    mockGetContentPage.mockRejectedValue(error)
    mockFindLocalizedContentSlug.mockResolvedValue(null)
    await expect(renderPage(['about'])).rejects.toThrow('NEXT_NOT_FOUND')
    expect(degraded).toHaveBeenCalledTimes(marks)
  })

  it('404s a path with a file extension without asking the CMS', async () => {
    await expect(renderPage(['about.html'])).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockGetContentPage).not.toHaveBeenCalled()
  })
})

describe('CMS catch-all page metadata', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  function metadataFor(page: string[]) {
    return generateMetadata({
      params: Promise.resolve({ variant: '~d', locale: 'de', page }),
    })
  }

  it('titles a missing page as not found', async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    await expect(metadataFor(['does-not-exist'])).resolves.toEqual({
      title: 'de.notFound.title',
    })
  })

  it('titles a path with a file extension as not found', async () => {
    await expect(metadataFor(['about.html'])).resolves.toEqual({
      title: 'de.notFound.title',
    })
  })

  it("uses the page's CMS title when it exists", async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'ueber-uns',
      pageTitle: 'Über uns',
      components: [],
    })
    const metadata = await metadataFor(['ueber-uns'])
    expect(metadata.title).toBe('Über uns')
  })
})

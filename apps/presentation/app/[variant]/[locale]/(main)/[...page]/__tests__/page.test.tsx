/**
 * @jest-environment node
 */

const mockGetContentPage = jest.fn()
const mockFindLocalizedContentSlug = jest.fn()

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
  initRouteContext: ({ variant }: { variant: string }) =>
    variant.startsWith('~'),
}))
jest.mock('@/lib/request-context/site', () => ({
  tryGetSiteBaseUrl: () => undefined,
}))
jest.mock('@/lib/navigation', () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) =>
    `/${locale}${href === '/' ? '' : href}`,
}))
jest.mock('@/features/content/content-page', () => ({
  ContentPage: () => null,
}))
jest.mock('@/features/content/localized-page-redirect', () => ({
  LocalizedPageRedirect: () => null,
}))
jest.mock('@/features/content/get-content-page', () => ({
  getContentPage: (slug: string) => mockGetContentPage(slug),
}))
jest.mock('@/features/content/find-localized-content-slug', () => ({
  findLocalizedContentSlug: (slug: string, locale: string) =>
    mockFindLocalizedContentSlug(slug, locale),
}))

import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { LocalizedPageRedirect } from '@/features/content/localized-page-redirect'
import Page, { generateMetadata, generateStaticParams } from '../page'

function renderPage(page: string[]) {
  return Page({
    params: Promise.resolve({ variant: '~d', locale: 'de', page }),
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

  it('is generated on first request: no params are listed at build time', () => {
    expect(generateStaticParams()).toEqual([])
  })

  it("sends another locale's slug to the active locale's page", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    await expect(renderPage(['about'])).resolves.toEqual(
      <LocalizedPageRedirect href='/de/ueber-uns' />
    )
    expect(mockFindLocalizedContentSlug).toHaveBeenCalledWith('about', 'de')
  })

  it("sends another locale's homepage slug to the locale root", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('startseite')
    await expect(renderPage(['homepage'])).resolves.toEqual(
      <LocalizedPageRedirect href='/de' />
    )
  })

  it('404s when no locale has the slug', async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue(null)
    await expect(renderPage(['does-not-exist'])).rejects.toThrow(
      'NEXT_NOT_FOUND'
    )
  })

  it('404s without a cross-locale lookup while the BFF is unreachable', async () => {
    mockGetContentPage.mockRejectedValue(
      new BffUnreachableError('http://bff', 'ECONNREFUSED')
    )
    await expect(renderPage(['about'])).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockFindLocalizedContentSlug).not.toHaveBeenCalled()
  })

  it('404s a path that bypassed the proxy without asking the CMS', async () => {
    await expect(
      Page({
        params: Promise.resolve({
          variant: '.well-known',
          locale: 'a',
          page: ['b'],
        }),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(
      generateMetadata({
        params: Promise.resolve({
          variant: '.well-known',
          locale: 'a',
          page: ['b'],
        }),
      })
    ).resolves.toEqual({})
    expect(mockGetContentPage).not.toHaveBeenCalled()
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

  it("keeps another locale's slug out of the index", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    await expect(metadataFor(['about'])).resolves.toEqual({
      robots: 'noindex, follow',
    })
  })

  it('titles a missing page as not found', async () => {
    mockFindLocalizedContentSlug.mockResolvedValue(null)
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

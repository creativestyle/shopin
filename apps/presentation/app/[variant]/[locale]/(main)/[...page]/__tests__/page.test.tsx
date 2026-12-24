/**
 * @jest-environment node
 */

const mockGetContentPage = jest.fn()
const mockFindLocalizedContentSlug = jest.fn()
let mockSiteBaseUrl: string | undefined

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
  tryGetSiteBaseUrl: () => mockSiteBaseUrl,
}))
jest.mock('@/lib/navigation', () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) =>
    `/${locale}${href === '/' ? '' : href}`,
}))
jest.mock('@/features/content/content-page', () => ({
  ContentPage: () => null,
}))
jest.mock('@/features/content/localized-page-redirect', () => ({
  LocalizedPageRedirect: ({ href }: { href: string }) =>
    jest.requireActual('react').createElement('a', { href }, 'moved'),
}))
jest.mock('@/features/content/get-content-page', () => ({
  getContentPage: (slug: string) => mockGetContentPage(slug),
}))
jest.mock('@/features/content/find-localized-content-slug', () => ({
  findLocalizedContentSlug: (slug: string, locale: string) =>
    mockFindLocalizedContentSlug(slug, locale),
}))

import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { renderToStaticMarkup } from 'react-dom/server'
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

  it("sends another locale's slug to the active locale's page, by script before paint and by link", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    const html = renderToStaticMarkup(await renderPage(['about']))
    expect(html).toContain(
      '<script>location.replace("/de/ueber-uns"+location.search+location.hash)</script>'
    )
    expect(html).toContain('<a href="/de/ueber-uns">moved</a>')
    expect(mockFindLocalizedContentSlug).toHaveBeenCalledWith('about', 'de')
  })

  it("sends another locale's homepage slug to the locale root", async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('startseite')
    expect(renderToStaticMarkup(await renderPage(['homepage']))).toContain(
      '<a href="/de">moved</a>'
    )
  })

  it.each([
    ['is unreachable', new BffUnreachableError('http://bff', 'ECONNREFUSED')],
    [
      'fails',
      new Error('503 Service Unavailable (BFF GET /content/page/about)'),
    ],
  ])(
    'throws while the BFF %s, so the page answers 500 uncached instead of a cached 404',
    async (_name, error) => {
      mockGetContentPage.mockRejectedValue(error)
      await expect(renderPage(['about'])).rejects.toBe(error)
      expect(mockFindLocalizedContentSlug).not.toHaveBeenCalled()
    }
  )

  it('404s when the localized slug would lead to another host', async () => {
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('/evil.example')
    await expect(renderPage(['about'])).rejects.toThrow('NEXT_NOT_FOUND')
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

  it("titles another locale's slug as moved, with this locale's page as canonical", async () => {
    mockSiteBaseUrl = 'https://shop.example'
    mockGetContentPage.mockRejectedValue(new Error('404'))
    mockFindLocalizedContentSlug.mockResolvedValue('ueber-uns')
    await expect(metadataFor(['about'])).resolves.toEqual({
      title: 'de.common.pageMovedTitle',
      alternates: { canonical: 'https://shop.example/de/ueber-uns' },
    })
    mockSiteBaseUrl = undefined
  })

  it('titles a page the BFF failed to answer as not available, not as missing', async () => {
    mockGetContentPage.mockRejectedValue(
      new Error('502 Bad Gateway (BFF GET /content/page/about)')
    )
    await expect(metadataFor(['about'])).resolves.toEqual({
      title: 'de.common.pageLoadErrorTitle',
    })
    expect(mockFindLocalizedContentSlug).not.toHaveBeenCalled()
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

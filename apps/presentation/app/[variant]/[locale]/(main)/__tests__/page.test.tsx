/**
 * @jest-environment node
 */

const mockGetContentPage = jest.fn()

jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: ({ variant }: { variant: string }) =>
    variant.startsWith('~'),
}))
jest.mock('@/lib/request-context/site', () => ({
  tryGetSiteBaseUrl: () => undefined,
}))
jest.mock('@/lib/logger', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/features/content/content-page', () => ({
  ContentPage: () => null,
}))
jest.mock('@/features/content/get-content-page', () => ({
  getContentPage: (slug: string) => mockGetContentPage(slug),
}))

import Page, { generateMetadata, generateStaticParams } from '../page'

const bypassed = { variant: '.well-known', locale: 'change-password' }

describe('home page', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('is generated on first request: no params are listed at build time', () => {
    expect(generateStaticParams()).toEqual([])
  })

  it('404s a path that bypassed the proxy without asking the CMS', async () => {
    await expect(Page({ params: Promise.resolve(bypassed) })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    )
    await expect(
      generateMetadata({ params: Promise.resolve(bypassed) })
    ).resolves.toEqual({})
    expect(mockGetContentPage).not.toHaveBeenCalled()
  })

  it("asks for the locale's homepage", async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'startseite',
      pageTitle: 'Startseite',
      components: [],
      breadcrumb: [],
    })
    await generateMetadata({
      params: Promise.resolve({ variant: '~d', locale: 'de' }),
    })
    expect(mockGetContentPage).toHaveBeenCalledWith('startseite')
  })
})

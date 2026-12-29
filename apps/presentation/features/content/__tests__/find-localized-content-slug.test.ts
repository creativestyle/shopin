/**
 * @jest-environment node
 */

jest.mock('react', () => ({ cache: <T>(fn: T) => fn }))
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: jest.fn(async (opts: { locale: string }) => opts),
}))
jest.mock('@/lib/bff/bff-cache-options', () => ({
  getBffCacheOptions: jest.fn(),
}))
const mockGetContentPage = jest.fn()
jest.mock('../lib/content-service', () => ({
  ContentService: jest.fn((bffFetch: { locale: string }) => ({
    getContentPage: (slug: string) => mockGetContentPage(bffFetch.locale, slug),
  })),
}))

import { findLocalizedContentSlug } from '../find-localized-content-slug'

describe('findLocalizedContentSlug', () => {
  beforeEach(() => {
    mockGetContentPage.mockReset()
  })

  it("finds an English slug's German slug", async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'about',
      slugByLocale: { 'en-US': 'about', 'de-DE': 'ueber-uns' },
    })
    await expect(findLocalizedContentSlug('about', 'de')).resolves.toBe(
      'ueber-uns'
    )
    expect(mockGetContentPage).not.toHaveBeenCalledWith('de', expect.anything())
    expect(mockGetContentPage).toHaveBeenCalledWith('en', 'about')
  })

  it("finds a German slug's English slug", async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'ueber-uns',
      slugByLocale: { 'en-US': 'about', 'de-DE': 'ueber-uns' },
    })
    await expect(findLocalizedContentSlug('ueber-uns', 'en')).resolves.toBe(
      'about'
    )
    expect(mockGetContentPage).toHaveBeenCalledWith('de', 'ueber-uns')
  })

  it('returns null when no other locale has the slug', async () => {
    mockGetContentPage.mockRejectedValue(
      new Error('404 Not Found (BFF GET /content/page/does-not-exist)')
    )
    await expect(
      findLocalizedContentSlug('does-not-exist', 'de')
    ).resolves.toBeNull()
  })

  it('throws when the BFF fails: an outage must not read as a missing page', async () => {
    mockGetContentPage.mockRejectedValue(
      new Error('503 Service Unavailable (BFF GET /content/page/about)')
    )
    await expect(findLocalizedContentSlug('about', 'de')).rejects.toThrow('503')
  })

  it('returns null when the page has no slug for the target locale', async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'about',
      slugByLocale: { 'en-US': 'about' },
    })
    await expect(findLocalizedContentSlug('about', 'de')).resolves.toBeNull()
  })

  it('returns null when the target slug is the same, so it never redirects to itself', async () => {
    mockGetContentPage.mockResolvedValue({
      slug: 'privacy',
      slugByLocale: { 'en-US': 'privacy', 'de-DE': 'privacy' },
    })
    await expect(findLocalizedContentSlug('privacy', 'de')).resolves.toBeNull()
  })
})

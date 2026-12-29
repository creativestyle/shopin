/**
 * @jest-environment node
 */

jest.mock('react', () => ({ cache: <T>(fn: T) => fn }))
// Only the locale lookups are stubbed; everything else (e.g. the catalog route
// helpers used to recognise /p/ and /c/ paths) keeps its real implementation, so
// importing another constant here cannot silently make it undefined.
jest.mock('@config/constants', () => ({
  ...jest.requireActual('@config/constants'),
  listLocales: jest.fn(),
  urlPrefixToRfc: jest.fn(),
  PREVIEW_TOKEN_COOKIE: 'preview_token',
}))
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/draft-mode', () => ({ isPreviewTokenValid: jest.fn() }))
jest.mock('@/features/product/get-product-page', () => ({
  getProductPage: jest.fn(),
}))
jest.mock('@/features/productCollection/get-product-collection-page', () => ({
  getProductCollectionPage: jest.fn(),
}))
jest.mock('@/features/content/get-content-page', () => ({
  getContentPage: jest.fn(),
}))
jest.mock('@/features/content/homepage-slug', () => ({
  isHomepageSlug: jest.fn(),
}))
jest.mock('@/lib/variant/variant-key', () => ({
  decodeVariant: jest.fn(),
  isVariantSegment: jest.fn(),
}))

import { resolveLocalizedPath } from '../resolve-localized-path'
import { decodeVariant, isVariantSegment } from '@/lib/variant/variant-key'
import { getRequestVariant } from '@/lib/request-context/variant'
import { getProductPage } from '@/features/product/get-product-page'
import { getProductCollectionPage } from '@/features/productCollection/get-product-collection-page'
import { getContentPage } from '@/features/content/get-content-page'
import { isHomepageSlug } from '@/features/content/homepage-slug'
import { cookies } from 'next/headers'
import { isPreviewTokenValid } from '@/lib/draft-mode'

function mocks() {
  const config = jest.requireMock('@config/constants') as {
    listLocales: jest.Mock
    urlPrefixToRfc: jest.Mock
  }
  return {
    listLocales: config.listLocales,
    urlPrefixToRfc: config.urlPrefixToRfc,
    decodeVariant: jest.mocked(decodeVariant),
    isVariantSegment: jest.mocked(isVariantSegment),
    getProductPage: jest.mocked(getProductPage),
    getProductCollectionPage: jest.mocked(getProductCollectionPage),
    getContentPage: jest.mocked(getContentPage),
    isHomepageSlug: jest.mocked(isHomepageSlug),
    cookies: jest.mocked(cookies),
    isPreviewTokenValid: jest.mocked(isPreviewTokenValid),
  }
}

function withPreviewCookie(valid: boolean) {
  const m = mocks()
  m.cookies.mockResolvedValue({
    get: (name: string) =>
      name === 'preview_token' ? { name, value: 'tok' } : undefined,
  } as any)
  m.isPreviewTokenValid.mockReturnValue(valid)
}

describe('resolveLocalizedPath', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    const m = mocks()
    m.listLocales.mockReturnValue([
      { urlPrefix: 'en', language: 'en-US' },
      { urlPrefix: 'de', language: 'de-DE' },
    ])
    m.urlPrefixToRfc.mockImplementation((prefix: string) =>
      prefix === 'de' ? 'de-DE' : 'en-US'
    )
    m.isHomepageSlug.mockReturnValue(false)
    m.isVariantSegment.mockReturnValue(true)
    withPreviewCookie(false)
  })

  it('sets variant context via ALS so getRequestVariant() reads it inside the loader when variantSegment is provided', async () => {
    const m = mocks()
    const decodedVariant = {
      integrations: 'acme_finder_pages_none_acme',
    }
    m.decodeVariant.mockReturnValue(decodedVariant)

    let capturedVariant: Record<string, string> | undefined
    m.getProductPage.mockImplementation(async () => {
      capturedVariant = getRequestVariant()
      return { product: { slugByLocale: { 'de-DE': 'produkt-slug' } } } as any
    })

    await resolveLocalizedPath({
      path: '/en/p/product-slug',
      targetUrlPrefix: 'de',
      variantSegment: '~acme_finder_pages_none_acme',
    })

    expect(m.decodeVariant).toHaveBeenCalledWith('~acme_finder_pages_none_acme')
    expect(capturedVariant).toEqual(decodedVariant)
  })

  it('getRequestVariant() is undefined inside the loader when variantSegment is null', async () => {
    const m = mocks()

    let capturedVariant: Record<string, string> | undefined = undefined
    m.getProductPage.mockImplementation(async () => {
      capturedVariant = getRequestVariant()
      return { product: { slugByLocale: { 'de-DE': 'produkt-slug' } } } as any
    })

    await resolveLocalizedPath({
      path: '/en/p/product-slug',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(m.decodeVariant).not.toHaveBeenCalled()
    expect(capturedVariant).toBeUndefined()
  })

  it('resolves product paths via getProductPage', async () => {
    const m = mocks()

    m.getProductPage.mockResolvedValue({
      product: { slugByLocale: { 'de-DE': 'produkt-slug' } },
    } as any)

    const result = await resolveLocalizedPath({
      path: '/en/p/product-slug',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(m.getProductPage).toHaveBeenCalledWith('product-slug')
    expect(result).toBe('/de/p/produkt-slug')
  })

  it('resolves collection paths via getProductCollectionPage', async () => {
    const m = mocks()

    m.getProductCollectionPage.mockResolvedValue({
      slugByLocale: { 'de-DE': 'kollektion' },
    } as any)

    const result = await resolveLocalizedPath({
      path: '/en/c/collection-slug',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(m.getProductCollectionPage).toHaveBeenCalledWith('collection-slug')
    expect(result).toBe('/de/c/kollektion')
  })

  it('resolves content paths via getContentPage', async () => {
    const m = mocks()

    m.getContentPage.mockResolvedValue({
      slugByLocale: { 'de-DE': 'ueber-uns' },
    } as any)

    const result = await resolveLocalizedPath({
      path: '/en/about-us',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(m.getContentPage).toHaveBeenCalledWith('about-us', false)
    expect(result).toBe('/de/ueber-uns')
  })

  it('returns fallback path when the loader throws', async () => {
    const m = mocks()
    m.getProductPage.mockRejectedValue(new Error('BFF error'))

    const result = await resolveLocalizedPath({
      path: '/en/p/broken-slug',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(result).toBe('/de/p/broken-slug')
  })

  it('returns fallback path when slugByLocale has no entry for target locale', async () => {
    const m = mocks()

    m.getProductPage.mockResolvedValue({ product: { slugByLocale: {} } } as any)

    const result = await resolveLocalizedPath({
      path: '/en/p/no-translation',
      targetUrlPrefix: 'de',
      variantSegment: null,
    })

    expect(result).toBe('/de/p/no-translation')
  })

  it('returns fallback without calling any loader when variantSegment is not a valid segment', async () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValue(false)

    const result = await resolveLocalizedPath({
      path: '/en/p/product-slug',
      targetUrlPrefix: 'de',
      variantSegment: '~bogus',
    })

    expect(result).toBe('/de/p/product-slug')
    expect(m.getProductPage).not.toHaveBeenCalled()
    expect(m.decodeVariant).not.toHaveBeenCalled()
  })

  describe('input from outside', () => {
    const valid = {
      path: '/en/p/product-slug',
      targetUrlPrefix: 'de',
      variantSegment: null,
    }

    it.each([
      ['no input', undefined],
      ['a path that is no string', { ...valid, path: ['/en'] }],
      ['a path without a leading slash', { ...valid, path: 'en/p/x' }],
      ['a protocol-relative path', { ...valid, path: '//evil.example/p/x' }],
      [
        'a path over 2048 characters',
        { ...valid, path: `/${'a'.repeat(2048)}` },
      ],
      ['a query', { ...valid, path: '/en/p/x?variantId=1' }],
      ['a hash', { ...valid, path: '/en/p/x#a' }],
      ['a parent segment', { ...valid, path: '/en/p/x/../../../cart' }],
      ['a parent segment at the end', { ...valid, path: '/en/p/..' }],
      ['an encoded parent segment', { ...valid, path: '/en/p/x/%2E./cart' }],
      ['an encoded slash', { ...valid, path: '/en/p/x%2f..%2fcart' }],
      ['an encoded backslash', { ...valid, path: '/en/p/x%5Ccart' }],
      ['an unknown language', { ...valid, targetUrlPrefix: 'fr' }],
      [
        'another host as language',
        { ...valid, targetUrlPrefix: '/evil.example' },
      ],
      ['a variant that is no string', { ...valid, variantSegment: 1 }],
    ])('refuses %s before it reads anything', async (_, input) => {
      const m = mocks()
      await expect(
        resolveLocalizedPath(input as unknown as typeof valid)
      ).rejects.toThrow('Invalid input')
      expect(m.cookies).not.toHaveBeenCalled()
      expect(m.getProductPage).not.toHaveBeenCalled()
      expect(m.getContentPage).not.toHaveBeenCalled()
    })

    it.each([
      ['/', '/de'],
      ['/en', '/de'],
      [`/${'a'.repeat(2047)}`, `/de/${'a'.repeat(2047)}`],
      ['/en/c/shoes/running', '/de/c/shoes/running'],
      ['/de/%C3%BCber-uns', '/de/%C3%BCber-uns'],
      ['/en/v1.2/a..b', '/de/v1.2/a..b'],
    ])('takes the browser path %p', async (path, expected) => {
      const m = mocks()
      m.getContentPage.mockRejectedValue(new Error('no page'))
      m.getProductCollectionPage.mockRejectedValue(new Error('no page'))
      const result = await resolveLocalizedPath({ ...valid, path })
      expect(result).toBe(expected)
    })
  })

  describe('draft session', () => {
    it('resolves an explicit /preview path from draft content and keeps the segment', async () => {
      const m = mocks()
      withPreviewCookie(true)
      m.getContentPage.mockResolvedValue({
        slugByLocale: { 'en-US': 'about-us' },
      } as any)

      const result = await resolveLocalizedPath({
        path: '/de/preview/ueber-uns',
        targetUrlPrefix: 'en',
        variantSegment: null,
      })

      expect(m.getContentPage).toHaveBeenCalledWith('ueber-uns', true)
      expect(result).toBe('/en/preview/about-us')
    })

    it('loads draft content for a clean URL when the cookie is valid', async () => {
      const m = mocks()
      withPreviewCookie(true)
      m.getContentPage.mockResolvedValue({
        slugByLocale: { 'en-US': 'about-us' },
      } as any)

      const result = await resolveLocalizedPath({
        path: '/de/ueber-uns',
        targetUrlPrefix: 'en',
        variantSegment: null,
      })

      expect(m.getContentPage).toHaveBeenCalledWith('ueber-uns', true)
      expect(result).toBe('/en/about-us')
    })

    it('loads published content when the cookie is invalid', async () => {
      const m = mocks()
      withPreviewCookie(false)
      m.getContentPage.mockResolvedValue({
        slugByLocale: { 'en-US': 'about-us' },
      } as any)

      await resolveLocalizedPath({
        path: '/de/preview/ueber-uns',
        targetUrlPrefix: 'en',
        variantSegment: null,
      })

      expect(m.getContentPage).toHaveBeenCalledWith('ueber-uns', false)
    })

    it('keeps app routes on published content during a draft session', async () => {
      const m = mocks()
      withPreviewCookie(true)
      m.getContentPage.mockRejectedValue(new Error('no page'))

      await resolveLocalizedPath({
        path: '/de/cart',
        targetUrlPrefix: 'en',
        variantSegment: null,
      })

      expect(m.getContentPage).toHaveBeenCalledWith('cart', false)
    })

    it('keeps /preview in the fallback when the loader throws', async () => {
      const m = mocks()
      withPreviewCookie(true)
      m.getContentPage.mockRejectedValue(new Error('BFF error'))

      const result = await resolveLocalizedPath({
        path: '/de/preview/ueber-uns',
        targetUrlPrefix: 'en',
        variantSegment: null,
      })

      expect(result).toBe('/en/preview/ueber-uns')
    })
  })
})

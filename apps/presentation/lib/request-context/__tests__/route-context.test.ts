/**
 * @jest-environment node
 *
 * initRouteContext is the per-segment initialiser that every server page/layout
 * under [variant]/[locale] must call. It atomically sets both the next-intl
 * locale and the request variant so neither can be set without the other.
 *
 * These tests confirm that initRouteContext delegates correctly to both
 * setRequestLocale and setRequestVariantFromSegment(variant).
 */

jest.mock('next-intl/server', () => ({ setRequestLocale: jest.fn() }))
jest.mock('../variant', () => ({ setRequestVariantFromSegment: jest.fn() }))
jest.mock('../site', () => ({ setRequestSiteFromSegment: jest.fn() }))
jest.mock('@/lib/variant/variant-key', () => ({
  isVariantSegment: jest.fn(),
}))

import { initRouteContext } from '../route-context'

function mocks() {
  return {
    setRequestLocale: jest.mocked(
      jest.requireMock('next-intl/server').setRequestLocale as jest.Mock
    ),
    setRequestVariantFromSegment: jest.mocked(
      jest.requireMock('../variant').setRequestVariantFromSegment as jest.Mock
    ),
    setRequestSiteFromSegment: jest.mocked(
      jest.requireMock('../site').setRequestSiteFromSegment as jest.Mock
    ),
    isVariantSegment: jest.mocked(
      jest.requireMock('@/lib/variant/variant-key')
        .isVariantSegment as jest.Mock
    ),
  }
}

describe('initRouteContext', () => {
  beforeEach(() => jest.clearAllMocks())

  it('calls setRequestLocale with the provided locale', () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValue(true)
    initRouteContext({
      variant: '~acme_none_pages_none_acme',
      locale: 'en',
    })
    expect(m.setRequestLocale).toHaveBeenCalledWith('en')
  })

  it('calls setRequestVariantFromSegment with the raw variant segment', () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValue(true)
    initRouteContext({
      variant: '~acme_none_pages_none_acme',
      locale: 'en',
    })
    expect(m.setRequestVariantFromSegment).toHaveBeenCalledWith(
      '~acme_none_pages_none_acme'
    )
  })

  it('sets the request site from the same segment', () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValue(true)
    initRouteContext({ variant: '~acme_none_pages_none_acme~1', locale: 'en' })
    expect(m.setRequestSiteFromSegment).toHaveBeenCalledWith(
      '~acme_none_pages_none_acme~1'
    )
  })

  it('sets both locale and variant on every call — neither is conditional', () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValue(true)
    initRouteContext({
      variant: '~acme_none_pages_none_acme',
      locale: 'de',
    })
    expect(m.setRequestLocale).toHaveBeenCalledTimes(1)
    expect(m.setRequestVariantFromSegment).toHaveBeenCalledTimes(1)
  })

  it('tells whether it set the context: a cached page without it must read nothing locale-bound', () => {
    const m = mocks()
    m.isVariantSegment.mockReturnValueOnce(true).mockReturnValueOnce(false)
    expect(
      initRouteContext({ variant: '~acme_none_pages_none_acme', locale: 'en' })
    ).toBe(true)
    expect(initRouteContext({ variant: '.well-known', locale: 'x' })).toBe(
      false
    )
  })

  it('no-ops on a non-variant segment without throwing', () => {
    // Routing decisions (notFound()) belong in the layout. initRouteContext must
    // not interfere with paths it does not own — e.g. dot-prefixed paths that
    // bypassed the middleware matcher and landed on the [variant] dynamic route.
    const m = mocks()
    m.isVariantSegment.mockReturnValue(false)
    expect(() =>
      initRouteContext({ variant: 'malformed', locale: 'en' })
    ).not.toThrow()
    expect(m.setRequestLocale).not.toHaveBeenCalled()
    expect(m.setRequestVariantFromSegment).not.toHaveBeenCalled()
    expect(m.setRequestSiteFromSegment).not.toHaveBeenCalled()
  })
})

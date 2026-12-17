/**
 * @jest-environment node
 */
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  // Like React's cache within one request: one holder for the whole test file.
  cache: <T extends () => unknown>(fn: T) => {
    const cached = fn()
    return () => cached
  },
}))

import { setRequestSiteFromSegment, tryGetSiteBaseUrl } from '../site'

const VARIANT = '~acme_none_pages_none_acme'
const original = { ...process.env }

describe('request site', () => {
  beforeEach(() => {
    process.env.SITE_URLS = 'https://shop.example,https://other.example/demo'
  })
  afterAll(() => {
    process.env = original
  })

  it('is the default site for a segment without a site suffix', () => {
    setRequestSiteFromSegment(VARIANT)
    expect(tryGetSiteBaseUrl()).toBe('https://shop.example')
  })

  it('is the listed site the suffix names', () => {
    setRequestSiteFromSegment(`${VARIANT}~1`)
    expect(tryGetSiteBaseUrl()).toBe('https://other.example/demo')
  })

  it('is undefined for an index outside the list, never another site', () => {
    setRequestSiteFromSegment(`${VARIANT}~7`)
    expect(tryGetSiteBaseUrl()).toBeUndefined()
  })

  it('is undefined when no site is configured', () => {
    process.env.SITE_URLS = ''
    process.env.FRONTEND_URL = ''
    setRequestSiteFromSegment(VARIANT)
    expect(tryGetSiteBaseUrl()).toBeUndefined()
  })
})

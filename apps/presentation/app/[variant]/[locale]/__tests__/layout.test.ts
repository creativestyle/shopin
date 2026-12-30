/**
 * @jest-environment node
 */
jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
// what the layout reads from the request, so the tree it renders can be checked
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('next-intl/server', () => ({
  getMessages: jest.fn(async () => ({})),
}))
jest.mock('@/features/store-config/get-store-config-server', () => ({
  getStoreConfig: jest.fn(async () => ({})),
}))

import { notFound } from 'next/navigation'
import { SignedOutNotice } from '../../../signed-out-notice'
import LocaleLayout, { generateMetadata } from '../layout'

/** Whether the element tree holds an element of `type`. */
function holds(node: unknown, type: unknown): boolean {
  if (Array.isArray(node)) {
    return node.some((child) => holds(child, type))
  }
  if (!node || typeof node !== 'object') {
    return false
  }
  const element = node as { type?: unknown; props?: { children?: unknown } }
  return element.type === type || holds(element.props?.children, type)
}

const VARIANT = '~acme_none_pages_none_acme'
const original = { ...process.env }

const metadataFor = (variant: string) =>
  generateMetadata({ params: Promise.resolve({ variant }) })

describe('locale layout per site', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.SITE_URLS = 'https://shop.example,https://other.example/demo'
  })
  afterAll(() => {
    process.env = original
  })

  it('sets metadataBase to the default site without a site suffix', async () => {
    expect((await metadataFor(VARIANT)).metadataBase?.toString()).toBe(
      'https://shop.example/'
    )
  })

  it('sets metadataBase to the site the suffix names, base path included', async () => {
    expect((await metadataFor(`${VARIANT}~1`)).metadataBase?.toString()).toBe(
      'https://other.example/demo'
    )
  })

  it('keeps the Open Graph and Twitter images relative, so they resolve against it', async () => {
    const metadata = await metadataFor(`${VARIANT}~1`)
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({ url: '/og-image.png' }),
    ])
    expect(metadata.twitter?.images).toEqual(['/og-image.png'])
  })

  it('is not found for a site index outside the list', async () => {
    await expect(
      LocaleLayout({
        params: Promise.resolve({ variant: `${VARIANT}~2`, locale: 'en' }),
        children: null,
      })
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('mounts the signed-out notice on every page', async () => {
    const tree = await LocaleLayout({
      params: Promise.resolve({ variant: VARIANT, locale: 'en' }),
      children: null,
    })

    expect(holds(tree, SignedOutNotice)).toBe(true)
  })

  it('lets a listed second site through', async () => {
    await LocaleLayout({
      params: Promise.resolve({ variant: `${VARIANT}~1`, locale: 'en' }),
      children: null,
    }).catch(() => undefined) // rendering further needs the request scope; only the guard matters here
    expect(notFound).not.toHaveBeenCalled()
  })
})

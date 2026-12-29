/**
 * @jest-environment node
 */

jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: ({ variant }: { variant: string }) =>
    variant.startsWith('~'),
}))
jest.mock('@/components/layout/header', () => ({ Header: () => null }))
jest.mock('@/components/layout/footer', () => ({ Footer: () => null }))
jest.mock('@/components/layout/site-top-bar', () => ({
  SiteTopBar: () => null,
}))
jest.mock('@/components/layout/draft-mode-banner', () => ({
  DraftModeSessionBanner: () => null,
}))

import Layout from '../layout'

describe('main layout', () => {
  // Next renders it beside the parent layout, which 404s such a path: reading the request would fail the cached page
  it('404s a path that bypassed the proxy instead of rendering the header', async () => {
    await expect(
      Layout({
        params: Promise.resolve({
          variant: '.well-known',
          locale: 'change-password',
        }),
        children: null,
      })
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('renders a page of a valid variant', async () => {
    await expect(
      Layout({
        params: Promise.resolve({ variant: '~d', locale: 'en' }),
        children: null,
      })
    ).resolves.toBeTruthy()
  })
})

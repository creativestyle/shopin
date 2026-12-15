/**
 * @jest-environment node
 */
jest.mock('next/headers', () => ({ headers: jest.fn() }))
jest.mock('@/lib/logger', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/features/seo/get-sitemap-entries', () => ({
  getSitemapEntries: jest.fn().mockResolvedValue([]),
}))
// Models Next's documented key: the key parts plus the call's arguments.
jest.mock('next/cache', () => {
  const store = new Map<string, unknown>()
  return {
    mockStore: store,
    unstable_cache: jest.fn(
      (fn: (...args: unknown[]) => Promise<unknown>, keyParts: string[]) =>
        async (...args: unknown[]) => {
          const key = JSON.stringify([keyParts, args])
          if (!store.has(key)) {
            store.set(key, await fn(...args))
          }
          return store.get(key)
        }
    ),
  }
})

import { headers } from 'next/headers'
import { unstable_cache } from 'next/cache'
import { SITEMAP_REVALIDATE_SECONDS } from '@config/constants'
import { getSitemapEntries } from '@/features/seo/get-sitemap-entries'
import sitemap from '../sitemap'

const original = { ...process.env }
const [, , cacheOptions] = jest.mocked(unstable_cache).mock.calls[0] ?? []

function requestOn(requestHeaders: Record<string, string>) {
  jest.mocked(headers).mockResolvedValue(new Headers(requestHeaders) as never)
}

describe('sitemap route', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest
      .requireMock<{ mockStore: Map<string, unknown> }>('next/cache')
      .mockStore.clear()
    process.env.SITE_URLS = 'https://shop.example,https://other.example/demo'
  })
  afterAll(() => {
    process.env = original
  })

  it('lists the URLs of the listed host it is requested on', async () => {
    requestOn({ host: 'other.example' })
    await sitemap()
    expect(getSitemapEntries).toHaveBeenCalledWith('https://other.example/demo')
  })

  it('serves the default site on an unlisted host', async () => {
    requestOn({ host: 'internal:3000' })
    await sitemap()
    expect(getSitemapEntries).toHaveBeenCalledWith('https://shop.example')
  })

  it('uses a listed x-forwarded-host when Host is not listed', async () => {
    requestOn({ 'host': 'internal:3000', 'x-forwarded-host': 'other.example' })
    await sitemap()
    expect(getSitemapEntries).toHaveBeenCalledWith('https://other.example/demo')
  })

  it('lets a listed Host win over a forged x-forwarded-host', async () => {
    requestOn({ 'host': 'shop.example', 'x-forwarded-host': 'other.example' })
    await sitemap()
    expect(getSitemapEntries).toHaveBeenCalledWith('https://shop.example')
  })

  it('caches the crawl under one key per site URL, for SITEMAP_REVALIDATE_SECONDS, tagged bff-data', async () => {
    requestOn({ host: 'shop.example' })
    await sitemap()
    await sitemap()
    requestOn({ host: 'other.example' })
    await sitemap()
    expect(getSitemapEntries).toHaveBeenCalledTimes(2)
    expect(cacheOptions).toEqual({
      revalidate: SITEMAP_REVALIDATE_SECONDS,
      tags: ['bff-data'],
    })
  })

  it('is empty when no site is configured', async () => {
    process.env.SITE_URLS = ''
    process.env.FRONTEND_URL = ''
    requestOn({ host: 'shop.example' })
    await expect(sitemap()).resolves.toEqual([])
    expect(getSitemapEntries).not.toHaveBeenCalled()
  })
})

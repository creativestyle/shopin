/**
 * @jest-environment node
 */
/**
 * The shop's own pages (slot `Pages`, issue #345 criteria 22 and 23): with a stub `Pages = { setup }` the catch-all
 * renders the page with a working `bff`, its metadata never asks the CMS, a draft session (the proxy sends clean
 * paths to the preview route) still renders it, and only the shop's own keys are pages (`/constructor` is not).
 */
import { bffForPage } from '@/lib/shop-pages'

const SetupStub = () => null

const mockCms = jest.fn(async (slug: string, _draft?: boolean) => {
  throw Object.assign(
    new Error(`404 Not Found (BFF GET /content/page/${slug})`),
    { statusCode: 404 }
  )
})
const mockFetch = jest.fn(
  async (_path: string, _init?: RequestInit) =>
    new Response(JSON.stringify({ ok: true }), { status: 200 })
)

type PageProps = {
  params: Promise<Record<string, unknown>>
  searchParams: Promise<Record<string, string>>
}
type Rendered = { type: unknown; props: { bff: (path: string) => unknown } }

function load() {
  let mod:
    | {
        Page: (p: PageProps) => Promise<Rendered>
        generateMetadata: (p: PageProps) => Promise<unknown>
        Preview: (p: PageProps) => Promise<Rendered>
      }
    | undefined
  jest.isolateModules(() => {
    jest.doMock('server-only', () => ({}))
    jest.doMock('@/lib/slots', () => ({ Pages: { setup: SetupStub } }))
    jest.doMock('@/lib/request-context/route-context', () => ({
      initRouteContext: () => undefined,
    }))
    jest.doMock('@/lib/bff/core/bff-fetch-server', () => ({
      createBffFetchServer: async () => ({ fetch: mockFetch }),
    }))
    jest.doMock('@/features/content/get-content-page', () => ({
      getContentPage: (slug: string, draft?: boolean) => mockCms(slug, draft),
    }))
    jest.doMock('@/features/content/content-page', () => ({
      ContentPage: () => null,
    }))
    jest.doMock('@/features/product/product-page', () => ({
      ProductPage: () => null,
    }))
    jest.doMock('@/features/productCollection/product-collection-page', () => ({
      ProductCollectionPage: () => null,
    }))
    jest.doMock('@/lib/draft-mode', () => ({
      isPreviewTokenValid: () => true,
    }))
    jest.doMock('next/headers', () => ({
      cookies: async () => ({ has: () => true }),
    }))
    jest.doMock('next/navigation', () => ({
      notFound: () => {
        throw new Error('NEXT_NOT_FOUND')
      },
      redirect: () => {
        throw new Error('NEXT_REDIRECT')
      },
    }))
    const catchAll = require('@/app/[variant]/[locale]/(main)/[...page]/page')
    mod = {
      Page: catchAll.default,
      generateMetadata: catchAll.generateMetadata,
      Preview: require('@/app/[variant]/[locale]/preview/[[...path]]/page')
        .default,
    }
  })
  return mod!
}

const props = (key: string, segments: string[]): PageProps => ({
  params: Promise.resolve({ variant: '~', locale: 'en', [key]: segments }),
  searchParams: Promise.resolve({}),
})

beforeEach(() => {
  mockCms.mockClear()
  mockFetch.mockClear()
})

it('a Pages entry is rendered by the catch-all with a bff that reads from the BFF, without asking the CMS', async () => {
  const el = await load().Page(props('page', ['setup']))
  expect(el.type).toBe(SetupStub)
  await expect(el.props.bff('capabilities')).resolves.toEqual({ ok: true })
  expect(mockFetch).toHaveBeenCalledWith('/capabilities', {
    cache: 'no-store',
  })
  expect(mockCms).not.toHaveBeenCalled()
})

it("a shop page's metadata does not come from the CMS", async () => {
  await expect(
    load().generateMetadata(props('page', ['setup']))
  ).resolves.toEqual({})
  expect(mockCms).not.toHaveBeenCalled()
})

it('during a draft session (the preview route) a Pages entry still renders, not the CMS 404', async () => {
  const el = await load().Preview(props('path', ['setup']))
  expect(el.type).toBe(SetupStub)
  expect(mockCms).not.toHaveBeenCalled()
})

it.each([['constructor'], ['toString'], ['hasOwnProperty']])(
  '/%s is not a shop page: the CMS is asked and the route ends in 404',
  async (key) => {
    await expect(load().Page(props('page', [key]))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    )
    expect(mockCms).toHaveBeenCalledWith(key, undefined)
  }
)

it('bff rejects with "<status> <text>" when the BFF answers 4xx/5xx', async () => {
  const bff = bffForPage(
    async () =>
      new Response('{}', { status: 503, statusText: 'Service Unavailable' })
  )
  await expect(bff('/capabilities')).rejects.toThrow('503 Service Unavailable')
  const notFound = bffForPage(
    async () => new Response('{}', { status: 404, statusText: 'Not Found' })
  )
  await expect(notFound('x')).rejects.toThrow('404 Not Found')
})

/**
 * @jest-environment node
 */
import type { ReactElement } from 'react'

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
// The real registry: its selections come from the demo build each test gives
jest.unmock('@/lib/variant/registry')
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
  setRequestLocale: jest.fn(),
}))

const DEFAULT = 'mock_none_mock_mock_mock_none'
const OTHER = 'acme_none_mock_mock_acme_none'
/** What the BFF's /capabilities answers for this request's selection */
let capabilities: unknown
const bffFetch = jest.fn(async () => ({
  ok: true,
  json: async () => capabilities,
}))
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: jest.fn(async () => ({ fetch: bffFetch })),
}))
const served = (
  selection: string,
  commerce: string,
  auth: string,
  leftOut = {}
) => ({
  demo: true,
  selection,
  integrations: {
    commerce,
    'search': null,
    'cms': 'mock',
    'psp': 'mock',
    auth,
    'bot-protection': null,
  },
  unavailable: {},
  leftOut,
})
const paramsFor = (variant: string) =>
  Promise.resolve({ variant: `~${variant}`, locale: 'en' })

/** The page with the given demo.generated (what setup writes): null on a shop, a build with the demo on. */
async function pageWith(demo: unknown) {
  jest.resetModules()
  jest.doMock('@/lib/demo.generated', () => ({ demo }))
  const { default: Page } = await import('../page')
  const { notFound } = await import('next/navigation')
  return { Page, notFound }
}

describe('/setup', () => {
  it('answers 404 on a shop (demo.generated is null)', async () => {
    const { Page, notFound } = await pageWith(null)

    await expect(Page({ params: paramsFor('shop') })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    )
    expect(notFound).toHaveBeenCalled()
  })

  it('renders the switcher from the demo build, on the selection the BFF serves', async () => {
    capabilities = served(OTHER, 'acme', 'acme')
    const Selector = jest.fn(() => null)
    const build = {
      components: { Selector },
      integrations: {},
      selections: [DEFAULT, OTHER],
      defaultSelection: DEFAULT,
    }
    const { Page, notFound } = await pageWith(build)

    const page = (await Page({ params: paramsFor(OTHER) })) as ReactElement<{
      children: ReactElement<{ build: unknown; current: string }>
    }>

    expect(notFound).not.toHaveBeenCalled()
    expect(bffFetch).toHaveBeenCalledWith(
      '/capabilities',
      expect.objectContaining({ cache: 'no-store' })
    )
    const switcher = page.props.children
    expect(switcher.type).toBe(Selector)
    expect(switcher.props).toMatchObject({
      build,
      current: OTHER,
    })
  })

  it('marks as selected what the BFF serves, not a choice it refused, and passes what it left out', async () => {
    const leftOut = { commerce: ['acme'], auth: ['acme'] }
    capabilities = served('shop', 'mock', 'mock', leftOut)
    const Selector = jest.fn(() => null)
    const { Page } = await pageWith({
      components: { Selector },
      integrations: {},
      selections: [DEFAULT, OTHER],
      defaultSelection: DEFAULT,
    })

    const page = (await Page({ params: paramsFor(OTHER) })) as ReactElement<{
      children: ReactElement<{ current: string; leftOut: unknown }>
    }>

    expect(page.props.children.props).toMatchObject({
      current: DEFAULT,
      leftOut,
    })
  })
})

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

const DEFAULT = 'mock_none_mock_mock_mock'
const OTHER = 'commercetools_none_mock_mock_commercetools'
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

  it('renders the switcher from the demo build, on the visitor’s selection (not the default)', async () => {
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
    const switcher = page.props.children
    expect(switcher.type).toBe(Selector)
    expect(switcher.props).toMatchObject({
      build,
      current: OTHER,
    })
  })
})

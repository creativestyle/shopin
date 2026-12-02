/**
 * @jest-environment node
 */
import type { ReactElement } from 'react'

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
}))

const params = Promise.resolve({ variant: '~shop', locale: 'en' })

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

    await expect(Page({ params })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalled()
  })

  it('renders the switcher from the demo build, on the visitor’s selection', async () => {
    const Selector = jest.fn(() => null)
    const build = {
      components: { Selector },
      integrations: {},
      selections: ['mock_none_mock_mock_mock'],
      defaultSelection: 'mock_none_mock_mock_mock',
    }
    const { Page, notFound } = await pageWith(build)

    const page = (await Page({ params })) as ReactElement<{
      children: ReactElement<{ build: unknown; current: string }>
    }>

    expect(notFound).not.toHaveBeenCalled()
    const switcher = page.props.children
    expect(switcher.type).toBe(Selector)
    expect(switcher.props).toMatchObject({
      build,
      current: 'mock_none_mock_mock_mock',
    })
  })
})

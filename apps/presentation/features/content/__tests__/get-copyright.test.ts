/**
 * @jest-environment node
 */

import type { FooterResponse } from '@core/contracts/content/layout'
import { getCopyright } from '../get-copyright'
import { getFooterLayout } from '../get-layout'

jest.mock('../get-layout', () => ({
  getFooterLayout: jest.fn(),
}))
jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))

function footer(copyright?: string): FooterResponse {
  return { sections: [], legalLinks: [], copyright }
}

describe('getCopyright', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("gives the CMS footer's copyright, trimmed", async () => {
    jest.mocked(getFooterLayout).mockResolvedValue(footer('  © Shop  '))
    expect(await getCopyright()).toBe('© Shop')
  })

  it.each([
    ['no footer', null],
    ['a footer without one', footer()],
    ['a blank one', footer('   ')],
  ])('gives the translated copyright for %s', async (_, layout) => {
    jest.mocked(getFooterLayout).mockResolvedValue(layout)
    expect(await getCopyright()).toBe('legalBar.copyright')
  })

  it('reads the draft footer in draft mode', async () => {
    jest.mocked(getFooterLayout).mockResolvedValue(null)
    await getCopyright(true)
    expect(getFooterLayout).toHaveBeenCalledWith(true)
  })
})

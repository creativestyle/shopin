import { screen } from '@testing-library/react'
import { MyDataTabs } from '../my-data-tabs'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSelectedLayoutSegment: () => null,
}))

describe('MyDataTabs', () => {
  it.each([
    ['en', 'My Data'],
    ['de', 'Meine Daten'],
  ] as const)('names its tab list in %s', async (locale, name) => {
    const { container } = renderInLocale(
      <MyDataTabs>
        <p>Personal data form</p>
      </MyDataTabs>,
      locale
    )

    expect(screen.getByRole('tablist', { name })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})

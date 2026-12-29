import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SearchBar } from '@/components/ui/search-bar'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

describe('SearchBar', () => {
  it('triggers onSearch on Enter', async () => {
    const user = userEvent.setup()
    const onSearch = jest.fn()
    renderInLocale(
      <SearchBar
        placeholder='Search…'
        onSearch={onSearch}
      />,
      'en'
    )
    const input = screen.getByRole('textbox', { name: 'Search' })
    await user.type(input, 'jeans{enter}')
    expect(onSearch).toHaveBeenCalledWith('jeans')
  })

  it.each([
    ['en', 'Search'],
    ['de', 'Suche'],
  ] as const)('names the field in %s', async (locale, name) => {
    const { container } = renderInLocale(<SearchBar />, locale)

    expect(screen.getByRole('textbox', { name })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})

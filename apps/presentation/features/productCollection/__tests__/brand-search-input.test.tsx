import { screen } from '@testing-library/react'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'
import { BrandSearchInput } from '../components/brand-search-input'

jest.unmock('next-intl')

describe('BrandSearchInput', () => {
  it.each([
    ['en', 'Search by name'],
    ['de', 'Nach Name suchen'],
  ] as const)('names the field in %s', async (locale, name) => {
    const { container } = renderInLocale(
      <BrandSearchInput
        value=''
        onChange={jest.fn()}
      />,
      locale
    )

    expect(screen.getByRole('textbox', { name })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('darkens its border to gray-950 on focus, 6:1 against the gray-400 at rest', () => {
    renderInLocale(
      <BrandSearchInput
        value=''
        onChange={jest.fn()}
      />,
      'en'
    )

    const field = screen.getByRole('textbox', { name: 'Search by name' })
    expect(field).toHaveClass('border-gray-400', 'focus:border-gray-950')
  })

  it('makes the clear button a 24 px target', async () => {
    const { container } = renderInLocale(
      <BrandSearchInput
        value='Nike'
        onChange={jest.fn()}
      />,
      'en'
    )

    expect(
      screen.getByRole('button', { name: 'Clear search by name' })
    ).toHaveClass('size-6')
    await expectNoAxeViolations(container)
  })
})

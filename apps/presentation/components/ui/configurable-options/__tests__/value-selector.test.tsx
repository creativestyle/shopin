import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ValueSelector } from '@/components/ui/configurable-options/selectors/value-selector'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

describe('ValueSelector', () => {
  it('shows more sizes when clicking show more', async () => {
    const user = userEvent.setup()
    renderInLocale(
      <ValueSelector
        options={[
          { label: 'S' },
          { label: 'M' },
          { label: 'L' },
          { label: 'XL' },
        ]}
        maxVisible={2}
      />,
      'en'
    )
    // Initially only maxVisible option buttons should be present (exclude "show more" button)
    expect(
      screen.getAllByRole('button', { name: /^(S|M|L|XL)$/i }).length
    ).toBe(2)

    const btn = screen.getByTestId('show-more-sizes')
    await user.click(btn)
    // After expanding, all option buttons should be visible
    expect(
      screen.getAllByRole('button', { name: /^(S|M|L|XL)$/i }).length
    ).toBe(4)
    expect(screen.queryByTestId('show-more-sizes')).not.toBeInTheDocument()
  })

  it.each([
    ['en', 'L, out of stock', 'Show 2 more sizes'],
    ['de', 'L, nicht vorrätig', 'Zeige 2 weitere Größen'],
  ] as const)(
    'exposes the chosen size as pressed and names the others in %s',
    async (locale, soldOutName, showMoreName) => {
      const { container } = renderInLocale(
        <ValueSelector
          options={[
            { label: 'S' },
            { label: 'M' },
            { label: 'L', outOfStock: true },
            { label: 'XL' },
            { label: 'XXL' },
          ]}
          value='M'
          maxVisible={3}
        />,
        locale
      )

      expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByRole('button', { name: 'S' })).toHaveAttribute(
        'aria-pressed',
        'false'
      )
      expect(screen.getByRole('button', { name: soldOutName })).toHaveAttribute(
        'aria-pressed',
        'false'
      )
      expect(
        screen.getByRole('button', { name: showMoreName })
      ).not.toHaveAttribute('aria-pressed')
      await expectNoAxeViolations(container)
    }
  )
})

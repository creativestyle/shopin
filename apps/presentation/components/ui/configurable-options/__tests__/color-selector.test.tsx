import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ColorSelector } from '@/components/ui/configurable-options/selectors/color-selector'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

describe('ColorSelector', () => {
  it('selects a color when clicked', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    renderInLocale(
      <ColorSelector
        options={[
          { label: 'Red', swatch: '#f00' },
          { label: 'Blue', swatch: '#00f' },
        ]}
        onChange={onChange}
      />,
      'en'
    )
    await user.click(screen.getByRole('button', { name: 'Red' }))
    expect(onChange).toHaveBeenCalledWith('Red')
  })

  it.each([
    ['en', 'Blue, out of stock'],
    ['de', 'Blue, nicht vorrätig'],
  ] as const)(
    'exposes the chosen colour as pressed and names a sold-out one in %s',
    async (locale, soldOutName) => {
      const { container } = renderInLocale(
        <ColorSelector
          options={[
            { label: 'Red', swatch: '#f00' },
            { label: 'Blue', swatch: '#00f', outOfStock: true },
          ]}
          value='Red'
        />,
        locale
      )

      expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByRole('button', { name: soldOutName })).toHaveAttribute(
        'aria-pressed',
        'false'
      )
      await expectNoAxeViolations(container)
    }
  )
})

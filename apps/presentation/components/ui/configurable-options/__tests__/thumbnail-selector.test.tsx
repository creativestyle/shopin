import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThumbnailSelector } from '@/components/ui/configurable-options/selectors/thumbnail-selector'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

describe('ThumbnailSelector', () => {
  it('selects a thumbnail on click', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    renderInLocale(
      <ThumbnailSelector
        options={[
          { label: 'Variant 1', imageSrc: '/img.jpg' },
          { label: 'Variant 2', imageSrc: '/img.jpg' },
        ]}
        onChange={onChange}
      />,
      'en'
    )
    await user.click(screen.getByRole('button', { name: 'Variant 1' }))
    expect(onChange).toHaveBeenCalledWith('Variant 1')
  })

  it('names an out-of-stock thumbnail so, and keeps it selectable', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    renderInLocale(
      <ThumbnailSelector
        options={[
          { label: 'Variant 1', imageSrc: '/img.jpg' },
          { label: 'Variant 2', imageSrc: '/img.jpg', outOfStock: true },
        ]}
        onChange={onChange}
      />,
      'en'
    )
    const soldOut = screen.getByRole('button', {
      name: 'Variant 2, out of stock',
    })

    expect(soldOut).toHaveAttribute('title', 'Variant 2, out of stock')
    expect(soldOut).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Variant 1' })).toBeEnabled()
    await user.click(soldOut)
    expect(onChange).toHaveBeenCalledWith('Variant 2')
  })

  it.each([
    ['en', 'Variant 2, out of stock'],
    ['de', 'Variant 2, nicht vorrätig'],
  ] as const)(
    'exposes the chosen thumbnail as pressed and names a sold-out one in %s',
    async (locale, soldOutName) => {
      const { container } = renderInLocale(
        <ThumbnailSelector
          options={[
            { label: 'Variant 1', imageSrc: '/img.jpg' },
            { label: 'Variant 2', imageSrc: '/img.jpg', outOfStock: true },
          ]}
          value='Variant 1'
        />,
        locale
      )

      expect(screen.getByRole('button', { name: 'Variant 1' })).toHaveAttribute(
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

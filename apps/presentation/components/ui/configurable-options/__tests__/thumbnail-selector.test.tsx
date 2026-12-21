import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThumbnailSelector } from '@/components/ui/configurable-options/selectors/thumbnail-selector'

// Values show in the text, so a test can read the name with its value
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    [key, ...Object.values(values ?? {})].join(' '),
}))

describe('ThumbnailSelector', () => {
  it('selects a thumbnail on click', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(
      <ThumbnailSelector
        options={[
          { label: 'Variant 1', imageSrc: '/img.jpg' },
          { label: 'Variant 2', imageSrc: '/img.jpg' },
        ]}
        onChange={onChange}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Variant 1' }))
    expect(onChange).toHaveBeenCalledWith('Variant 1')
  })

  it('names an out-of-stock thumbnail so, and keeps it selectable', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(
      <ThumbnailSelector
        options={[
          { label: 'Variant 1', imageSrc: '/img.jpg' },
          { label: 'Variant 2', imageSrc: '/img.jpg', outOfStock: true },
        ]}
        onChange={onChange}
      />
    )
    const soldOut = screen.getByRole('button', {
      name: 'optionOutOfStock Variant 2',
    })

    expect(soldOut).toHaveAttribute('title', 'optionOutOfStock Variant 2')
    expect(soldOut).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Variant 1' })).toBeEnabled()
    await user.click(soldOut)
    expect(onChange).toHaveBeenCalledWith('Variant 2')
  })
})

import { render, screen } from '@testing-library/react'
import { Label } from '../label'

describe('Label', () => {
  it('shows the required asterisk without adding it to the name', () => {
    render(
      <>
        <Label
          htmlFor='city'
          required
        >
          City
        </Label>
        <input id='city' />
      </>
    )

    expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('textbox')).toHaveAccessibleName('City')
  })

  it('shows no asterisk when not required', () => {
    render(<Label>City</Label>)

    expect(screen.queryByText('*')).not.toBeInTheDocument()
  })
})

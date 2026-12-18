import { render, screen } from '@testing-library/react'
import { ForgotPasswordSuccess } from '../auth-forgot-password-success'

const NS = 'account.forgotPassword'

describe('ForgotPasswordSuccess', () => {
  it('focuses its heading, described by the text below, so screen readers read both', () => {
    render(<ForgotPasswordSuccess />)

    const heading = screen.getByRole('heading', {
      level: 1,
      name: `${NS}.successTitle`,
    })
    expect(heading).toHaveFocus()
    expect(heading).toHaveAccessibleDescription(`${NS}.successDescription`)
  })

  it('offers no reset link: the link only ever comes by e-mail', () => {
    render(<ForgotPasswordSuccess />)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

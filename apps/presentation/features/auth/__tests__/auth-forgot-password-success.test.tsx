import { render, screen } from '@testing-library/react'
import { ForgotPasswordSuccess } from '../auth-forgot-password-success'

const NS = 'account.forgotPassword'

describe('ForgotPasswordSuccess', () => {
  it('focuses its heading so screen readers read the confirmation', () => {
    render(<ForgotPasswordSuccess />)

    const heading = screen.getByRole('heading', {
      level: 1,
      name: `${NS}.successTitle`,
    })
    expect(heading).toHaveFocus()
    expect(screen.getByText(`${NS}.successDescription`)).toBeVisible()
  })

  it('offers no reset link: the link only ever comes by e-mail', () => {
    render(<ForgotPasswordSuccess />)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

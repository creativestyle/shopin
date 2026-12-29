import { render, screen } from '@testing-library/react'
import { ForgotPasswordSuccess } from '../auth-forgot-password-success'

const NS = 'account.forgotPassword'

describe('ForgotPasswordSuccess', () => {
  it('has its title as its only heading, at level 1', () => {
    render(<ForgotPasswordSuccess />)

    expect(screen.getAllByRole('heading')).toEqual([
      screen.getByRole('heading', { level: 1, name: `${NS}.successTitle` }),
    ])
  })

  it('focuses its heading, described by the text below, so screen readers read both', () => {
    render(<ForgotPasswordSuccess />)

    const heading = screen.getByRole('heading', {
      level: 1,
      name: `${NS}.successTitle`,
    })
    expect(heading).toHaveFocus()
    expect(heading).toHaveAccessibleDescription(`${NS}.successDescription`)
  })

  it('leaves focus on a control the shopper moved to while the page loaded', () => {
    render(<button type='button'>outside</button>)
    const outside = screen.getByRole('button', { name: 'outside' })
    outside.focus()

    render(<ForgotPasswordSuccess />)

    expect(outside).toHaveFocus()
  })

  it('offers no reset link: the link only ever comes by e-mail', () => {
    render(<ForgotPasswordSuccess />)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { RegistrationSuccess } from '../auth-registration-success'

const NS = 'account.registrationSuccess'

describe('RegistrationSuccess', () => {
  it('has its title as its only heading, at level 1', () => {
    render(<RegistrationSuccess verifyEmailHref='/sign-up/verify-email' />)

    expect(screen.getAllByRole('heading')).toEqual([
      screen.getByRole('heading', { level: 1, name: `${NS}.title` }),
    ])
  })

  it('focuses its heading, described by the text below, so screen readers read both', () => {
    render(<RegistrationSuccess verifyEmailHref='/sign-up/verify-email' />)

    const heading = screen.getByRole('heading', {
      level: 1,
      name: `${NS}.title`,
    })
    expect(heading).toHaveFocus()
    expect(heading).toHaveAccessibleDescription(`${NS}.description`)
  })

  it('leaves focus on a control the shopper moved to while the page loaded', () => {
    render(<button type='button'>outside</button>)
    const outside = screen.getByRole('button', { name: 'outside' })
    outside.focus()

    render(<RegistrationSuccess verifyEmailHref='/sign-up/verify-email' />)

    expect(outside).toHaveFocus()
  })
})

import { render, screen } from '@testing-library/react'
import { ForgotPasswordForm } from '../auth-forgot-password-form'

jest.mock('../hooks/use-forgot-password', () => ({
  useForgotPassword: () => ({
    forgotPasswordMutation: { mutateAsync: jest.fn() },
  }),
}))

describe('ForgotPasswordForm', () => {
  it('uses an email input', () => {
    render(<ForgotPasswordForm />)

    expect(
      screen.getByLabelText('account.forgotPassword.emailLabel', {
        exact: false,
      })
    ).toHaveAttribute('type', 'email')
  })

  it('posts natively, so a submit before hydration keeps the email out of the URL', () => {
    render(<ForgotPasswordForm />)

    expect(document.querySelector('form')).toHaveAttribute('method', 'post')
  })
})

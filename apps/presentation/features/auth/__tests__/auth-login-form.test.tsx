import { render, screen } from '@testing-library/react'
import { LoginForm } from '../auth-login-form'

jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}))
jest.mock('../hooks/use-login', () => ({
  useLogin: () => ({ loginMutation: { mutateAsync: jest.fn() } }),
}))
jest.mock('../hooks/use-resend-verification-email', () => ({
  useResendVerificationEmail: () => ({
    resendVerificationEmailMutation: { mutateAsync: jest.fn() },
  }),
}))

describe('LoginForm', () => {
  it('uses an email input', () => {
    render(<LoginForm />)

    expect(
      screen.getByLabelText('account.signIn.emailLabel', { exact: false })
    ).toHaveAttribute('type', 'email')
  })

  it('posts natively, so a submit before hydration keeps the password out of the URL', () => {
    render(<LoginForm />)

    const form = screen
      .getByRole('button', { name: 'account.signIn.signInButton' })
      .closest('form')
    expect(form).toHaveAttribute('method', 'post')
  })
})

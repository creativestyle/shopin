import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ForgotPasswordForm } from '../auth-forgot-password-form'

const mockMutateAsync = jest.fn()

jest.mock('../hooks/use-forgot-password', () => ({
  useForgotPassword: () => ({
    forgotPasswordMutation: { mutateAsync: mockMutateAsync },
  }),
}))

const NS = 'account.forgotPassword'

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

  it('says accounts are not available, not that a link was sent, when the shop serves no sign-in', async () => {
    mockMutateAsync.mockResolvedValue({
      success: true,
      data: { success: false, statusCode: 404 },
    })
    const onSuccess = jest.fn()
    const user = userEvent.setup()
    render(<ForgotPasswordForm onSuccess={onSuccess} />)

    await user.type(
      screen.getByLabelText(`${NS}.emailLabel`, { exact: false }),
      'ada@example.com'
    )
    await user.click(screen.getByRole('button', { name: `${NS}.submitButton` }))

    expect(
      await screen.findByText(`${NS}.errors.accountsUnavailable`)
    ).toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

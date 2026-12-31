import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addToast } from '@/components/ui/toast'
import { LoginForm } from '../auth-login-form'

jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}))
const mockLogin = jest.fn()
jest.mock('../hooks/use-login', () => ({
  useLogin: () => ({ loginMutation: { mutateAsync: mockLogin } }),
}))
const mockResend = jest.fn()
jest.mock('../hooks/use-resend-verification-email', () => ({
  useResendVerificationEmail: () => ({
    resendVerificationEmailMutation: { mutateAsync: mockResend },
  }),
}))
jest.mock('@/components/ui/toast', () => ({
  ...jest.requireActual('@/components/ui/toast'),
  addToast: jest.fn(),
}))

const NS = 'account.signIn'

/** Signs in as an account whose e-mail is not confirmed yet, then asks for the confirmation again. */
async function resendAfterUnverifiedSignIn() {
  mockLogin.mockResolvedValue({
    success: true,
    data: {
      success: false,
      statusCode: 403,
      errorTranslationKey: 'errors.emailNotVerified',
    },
  })
  const user = userEvent.setup()
  render(<LoginForm />)
  await user.type(
    screen.getByLabelText(`${NS}.emailLabel`, { exact: false }),
    'ada@example.com'
  )
  await user.type(
    screen.getByLabelText(`${NS}.passwordLabel`, { exact: false }),
    'secret123'
  )
  await user.click(screen.getByRole('button', { name: `${NS}.signInButton` }))
  await user.click(
    await screen.findByRole('button', { name: `${NS}.resendButton` })
  )
}

describe('LoginForm', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('uses an email input', () => {
    render(<LoginForm />)

    expect(
      screen.getByLabelText('account.signIn.emailLabel', { exact: false })
    ).toHaveAttribute('type', 'email')
  })

  it('posts natively, so a submit before hydration keeps the password out of the URL', () => {
    render(<LoginForm />)

    const form = screen
      .getByRole('button', { name: `${NS}.signInButton` })
      .closest('form')
    expect(form).toHaveAttribute('method', 'post')
  })

  it.each([
    [
      'says customer accounts are not available when the shop serves no sign-in',
      404,
      'errors.accountsUnavailable',
    ],
    [
      'says the resend failed when the BFF refuses it',
      500,
      'errors.resendFailed',
    ],
  ])('resending the confirmation %s', async (_, statusCode, key) => {
    mockResend.mockResolvedValue({
      success: true,
      data: { success: false, statusCode },
    })

    await resendAfterUnverifiedSignIn()

    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: `${NS}.${key}`,
    })
  })
})

import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { LoginForm } from '../auth-login-form'

const mockLogin = jest.fn()
jest.mock('../hooks/use-login', () => ({
  useLogin: () => ({
    loginMutation: { mutateAsync: mockLogin, isPending: false },
  }),
}))
jest.mock('../hooks/use-resend-verification-email', () => ({
  useResendVerificationEmail: () => ({
    resendVerificationEmailMutation: { mutateAsync: jest.fn() },
  }),
}))
jest.mock('@/components/ui/toast', () => ({
  ...jest.requireActual('@/components/ui/toast'),
  addToast: jest.fn(),
}))

const NS = 'account.signIn'
const INVALID_CREDENTIALS = `${NS}.errors.unauthorized`
const EMAIL_NOT_VERIFIED = `${NS}.errors.emailNotVerified`

/** What the login mutation resolves to when the BFF refuses the sign-in with `statusCode`. */
const refused = (statusCode: number, errorTranslationKey: string) => ({
  success: true,
  data: { success: false, statusCode, errorTranslationKey },
})
const WRONG_PASSWORD = refused(401, 'errors.unauthorized')

/** Makes the next sign-in wait for the answer the test gives it, to look at the form meanwhile. */
function pendingLogin() {
  let settle: (answer: unknown) => void = () => {}
  mockLogin.mockReturnValueOnce(
    new Promise((resolve) => {
      settle = resolve
    })
  )
  return (answer: unknown) => act(async () => settle(answer))
}

/** Renders the form, fills it in and presses sign-in, as a shopper does; returns the live regions empty before. */
async function signIn() {
  const user = userEvent.setup()
  const view = render(<LoginForm />)
  await user.type(
    screen.getByLabelText(`${NS}.emailLabel`, { exact: false }),
    'ada@example.com'
  )
  await user.type(
    screen.getByLabelText(`${NS}.passwordLabel`, { exact: false }),
    'wrong-password'
  )
  const button = screen.getByRole('button', { name: `${NS}.signInButton` })
  const emptyRegions = screen
    .getAllByRole('alert')
    .filter((region) => region.textContent === '')
  await user.click(button)
  return { user, view, button, emptyRegions }
}

/** The live region that says `text`, once it does. */
const regionSaying = async (text: string) =>
  (await screen.findByText(text)).closest<HTMLElement>('[role="alert"]')

describe('LoginForm, a refused sign-in', () => {
  beforeEach(() => {
    mockLogin.mockReset()
    mockLogin.mockResolvedValue(WRONG_PASSWORD)
  })

  it('says a wrong e-mail or password in a live region that was there, empty, before sending', async () => {
    const { emptyRegions } = await signIn()

    const region = await regionSaying(INVALID_CREDENTIALS)
    expect(emptyRegions).toContain(region)
    expect(region?.textContent).toBe(INVALID_CREDENTIALS)
    expect(region).toHaveAttribute('aria-live', 'assertive')
  })

  it('keeps the pressed sign-in button focused while signing in and after the refusal, and sends nothing more meanwhile', async () => {
    const answer = pendingLogin()
    const { user, button } = await signIn()
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(1))

    expect(button).toHaveFocus()
    expect(button).toHaveAccessibleName(`${NS}.signingIn`)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).not.toBeDisabled()
    await user.keyboard('{Enter}')
    expect(mockLogin).toHaveBeenCalledTimes(1)

    await answer(WRONG_PASSWORD)

    expect(await screen.findByText(INVALID_CREDENTIALS)).toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(button).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('empties the live region when the form is sent again, so the same refusal is announced again', async () => {
    const { user, button } = await signIn()
    const region = await regionSaying(INVALID_CREDENTIALS)
    const answer = pendingLogin()

    await user.click(button)

    await waitFor(() => expect(region?.textContent).toBe(''))
    await answer(WRONG_PASSWORD)
    await waitFor(() => expect(region?.textContent).toBe(INVALID_CREDENTIALS))
  })

  it('says an unverified e-mail needs confirming in the same live region, with the resend outside it', async () => {
    mockLogin.mockResolvedValue(refused(403, 'errors.emailNotVerified'))
    const { emptyRegions } = await signIn()

    const region = await regionSaying(EMAIL_NOT_VERIFIED)
    expect(emptyRegions).toContain(region)
    expect(region?.textContent).toBe(EMAIL_NOT_VERIFIED)
    expect(
      within(region as HTMLElement).queryByRole('button')
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: `${NS}.resendButton` })
    ).toBeInTheDocument()
  })

  it('breaks no rule while it shows a refusal and its resend', async () => {
    mockLogin.mockResolvedValue(refused(403, 'errors.emailNotVerified'))
    const { view } = await signIn()
    await screen.findByText(EMAIL_NOT_VERIFIED)

    await expectNoAxeViolations(view.container)
  })
})

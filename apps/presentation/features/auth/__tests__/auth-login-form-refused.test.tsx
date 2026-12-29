import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addToast } from '@/components/ui/toast'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderWithQueryClient } from '@/test-utils/render'
import { LoginForm } from '../auth-login-form'

// The BFF client only: the form's own hooks run, with their error handling
const mockLogin = jest.fn()
const mockResend = jest.fn()
jest.mock('../hooks/use-auth-service', () => ({
  useAuthService: () => ({
    authService: {
      login: (...args: unknown[]) => mockLogin(...args),
      resendVerificationEmail: (...args: unknown[]) => mockResend(...args),
    },
  }),
}))
jest.mock('@/components/ui/toast', () => ({
  ...jest.requireActual('@/components/ui/toast'),
  addToast: jest.fn(),
}))

const NS = 'account.signIn'
const INVALID_CREDENTIALS = `${NS}.errors.unauthorized`
const EMAIL_NOT_VERIFIED = `${NS}.errors.emailNotVerified`
const RESENT = `${NS}.resendSuccess`

/** What the BFF client resolves a sign-in or resend to that the BFF refused with `statusCode`. */
const refused = (statusCode: number) => ({ success: false, statusCode })

/** Makes the next call of `mock` wait for the answer the test gives it, to look at the form meanwhile. */
function pendingAnswer(mock: jest.Mock) {
  let settle: (answer: unknown) => void = () => {}
  mock.mockReturnValueOnce(
    new Promise((resolve) => {
      settle = resolve
    })
  )
  return (answer: unknown) => act(async () => settle(answer))
}

/** Renders the form, fills it in and presses sign-in, as a shopper does; returns the live regions empty before. */
async function signIn() {
  const user = userEvent.setup()
  const view = renderWithQueryClient(<LoginForm />)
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

/** Signs in as an account whose e-mail is not confirmed, then puts focus on the resend button for the keyboard. */
async function focusResendAfterUnverifiedSignIn() {
  mockLogin.mockResolvedValue(refused(403))
  const signedIn = await signIn()
  const resend = await screen.findByRole('button', {
    name: `${NS}.resendButton`,
  })
  act(() => resend.focus())
  return { ...signedIn, resend, status: screen.getByRole('status') }
}

/** The live region that says `text`, once it does. */
const regionSaying = async (text: string) =>
  (await screen.findByText(text)).closest<HTMLElement>('[role="alert"]')

beforeEach(() => {
  mockLogin.mockReset()
  mockLogin.mockResolvedValue(refused(401))
  mockResend.mockReset()
  jest.mocked(addToast).mockClear()
})

describe('LoginForm, a refused sign-in', () => {
  it('says a wrong e-mail or password in a live region that was there, empty, before sending', async () => {
    const { emptyRegions } = await signIn()

    const region = await regionSaying(INVALID_CREDENTIALS)
    expect(emptyRegions).toContain(region)
    expect(region?.textContent).toBe(INVALID_CREDENTIALS)
    expect(region).toHaveAttribute('aria-live', 'assertive')
    // Shown, not only read out: the box around the region is visually hidden only while it is empty
    expect(region?.parentElement).not.toHaveClass('sr-only')
  })

  it('keeps the pressed sign-in button focused while signing in and after the refusal, and sends nothing more meanwhile', async () => {
    const answer = pendingAnswer(mockLogin)
    const { user, button } = await signIn()
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(1))

    expect(button).toHaveFocus()
    expect(button).toHaveAccessibleName(`${NS}.signingIn`)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).not.toBeDisabled()
    await user.keyboard('{Enter}')
    expect(mockLogin).toHaveBeenCalledTimes(1)

    await answer(refused(401))

    expect(await screen.findByText(INVALID_CREDENTIALS)).toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(button).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('empties the live region when the form is sent again, so the same refusal is announced again', async () => {
    const { user, button } = await signIn()
    const region = await regionSaying(INVALID_CREDENTIALS)
    const answer = pendingAnswer(mockLogin)

    await user.click(button)

    await waitFor(() => expect(region?.textContent).toBe(''))
    await answer(refused(401))
    await waitFor(() => expect(region?.textContent).toBe(INVALID_CREDENTIALS))
  })

  it.each([
    [
      'a rate-limited sign-in',
      new RateLimitError(),
      `${NS}.errors.tooManyRequests`,
    ],
    [
      'a sign-in the BFF never answers',
      new TypeError('Failed to fetch'),
      `${NS}.errors.loginFailed`,
    ],
  ])(
    'says %s once, in the live region, and shows no toast besides',
    async (_, error, message) => {
      mockLogin.mockRejectedValue(error)
      const { emptyRegions } = await signIn()

      const region = await regionSaying(message)
      expect(emptyRegions).toContain(region)
      expect(screen.getAllByText(message)).toHaveLength(1)
      expect(addToast).not.toHaveBeenCalled()
    }
  )

  it('says an unverified e-mail needs confirming in the same live region, with the resend outside it', async () => {
    mockLogin.mockResolvedValue(refused(403))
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
    mockLogin.mockResolvedValue(refused(403))
    const { view } = await signIn()
    await screen.findByText(EMAIL_NOT_VERIFIED)

    await expectNoAxeViolations(view.container)
  })
})

describe('LoginForm, resending the confirmation after a refused sign-in', () => {
  it('keeps the pressed resend button focused while sending and afterwards, and sends one resend', async () => {
    const answer = pendingAnswer(mockResend)
    const { user, resend } = await focusResendAfterUnverifiedSignIn()

    await user.keyboard('{Enter}')
    await waitFor(() => expect(resend).toHaveAttribute('aria-disabled', 'true'))
    expect(resend).toHaveFocus()
    expect(resend).toHaveAccessibleName(`${NS}.resendPending`)
    expect(resend).not.toBeDisabled()
    await user.keyboard('{Enter}')
    expect(mockResend).toHaveBeenCalledTimes(1)

    await answer({ success: true, emailToken: 'token-1' })

    expect(
      await screen.findByRole('link', { name: `${NS}.verifyEmailButton` })
    ).toBeInTheDocument()
    expect(resend).toBeInTheDocument()
    expect(resend).toHaveFocus()
    expect(resend).not.toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    ['with a link to confirm it', { success: true, emailToken: 'token-1' }],
    ['without a link', { success: true }],
  ])(
    'says the e-mail was sent %s, in a status region that was there, empty, before',
    async (_, answer) => {
      mockResend.mockResolvedValue(answer)
      const { user, status } = await focusResendAfterUnverifiedSignIn()
      expect(status.textContent).toBe('')

      await user.keyboard('{Enter}')

      await waitFor(() => expect(status.textContent).toBe(RESENT))
    }
  )

  it('empties the resend status when the form is sent again', async () => {
    mockResend.mockResolvedValue({ success: true })
    const { user, button, status } = await focusResendAfterUnverifiedSignIn()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(status.textContent).toBe(RESENT))

    await user.click(button)

    await waitFor(() => expect(status.textContent).toBe(''))
  })

  it('empties the resend status while a second resend is sent, so its success is announced again', async () => {
    mockResend.mockResolvedValueOnce({ success: true })
    const { user, status } = await focusResendAfterUnverifiedSignIn()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(status.textContent).toBe(RESENT))
    const answer = pendingAnswer(mockResend)

    await user.keyboard('{Enter}')

    await waitFor(() => expect(mockResend).toHaveBeenCalledTimes(2))
    expect(status.textContent).toBe('')
    await answer({ success: true })
    await waitFor(() => expect(status.textContent).toBe(RESENT))
  })

  it('says nothing was sent beside a refused resend that follows a sent one', async () => {
    mockResend.mockResolvedValueOnce({ success: true })
    const { user, status } = await focusResendAfterUnverifiedSignIn()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(status.textContent).toBe(RESENT))
    mockResend.mockResolvedValueOnce(refused(500))

    await user.keyboard('{Enter}')

    await waitFor(() => expect(addToast).toHaveBeenCalled())
    expect(status.textContent).toBe('')
  })

  it('shows nothing of a resend answered after the form was sent again', async () => {
    const answerResend = pendingAnswer(mockResend)
    const { user, button, status } = await focusResendAfterUnverifiedSignIn()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(mockResend).toHaveBeenCalledTimes(1))
    const answerLogin = pendingAnswer(mockLogin)
    await user.click(button)
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2))

    await answerResend({ success: true, emailToken: 'token-1' })
    await answerLogin(refused(401))

    expect(await screen.findByText(INVALID_CREDENTIALS)).toBeInTheDocument()
    expect(status.textContent).toBe('')
    expect(
      screen.queryByRole('link', { name: `${NS}.verifyEmailButton` })
    ).not.toBeInTheDocument()
  })
})

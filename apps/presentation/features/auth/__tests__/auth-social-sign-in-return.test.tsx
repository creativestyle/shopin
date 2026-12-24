import { act, configure, screen } from '@testing-library/react'
import { renderInLocale } from '@/test-utils/intl'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { addToast } from '@/components/ui/toast'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SocialSignInReturn } from '../auth-social-sign-in-return'
import { rememberSocialSignInReturnTo } from '../lib/social-sign-in-return-to'

jest.unmock('next-intl')

const mockReplace = jest.fn()
jest.mock('@/lib/navigation', () => ({
  Link: ({ href, children, ...props }: React.ComponentProps<'a'>) => (
    <a
      href={href}
      {...props}
    >
      {children}
    </a>
  ),
  useRouter: () => ({ replace: mockReplace }),
}))
let mockSearchParams = new URLSearchParams()
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSearchParams: () => mockSearchParams,
}))
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({
    storeConfig: { socialProviders: [{ id: 'acme-id', name: 'Acme ID' }] },
  }),
}))
const mockComplete = jest.fn()
jest.mock('../hooks/use-social-sign-in', () => ({
  useCompleteSocialSignIn: () => ({
    completeSocialSignInMutation: { mutateAsync: mockComplete },
  }),
}))
jest.mock('@/components/ui/toast', () => ({
  ...jest.requireActual('@/components/ui/toast'),
  addToast: jest.fn(),
}))

/** Renders the return page's content for the answer in `query`, and lets the completion settle. */
async function returnWith(
  query: string,
  answer: unknown,
  { strict = false, locale = 'en' as 'en' | 'de' } = {}
) {
  mockSearchParams = new URLSearchParams(query)
  mockComplete.mockResolvedValue(answer)
  // At the root: wrapped inside the intl provider, Strict Mode ran the effects once
  configure({ reactStrictMode: strict })
  try {
    const view = renderInLocale(
      <SocialSignInReturn provider='acme-id' />,
      locale
    )
    await act(async () => {})
    return view
  } finally {
    configure({ reactStrictMode: false })
  }
}

const signedIn = { success: true, data: { success: true } }
const refused = (statusCode: number) => ({
  success: true,
  data: { success: false, statusCode },
})

describe('SocialSignInReturn', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    sessionStorage.clear()
  })

  it('says it signs the shopper in while the BFF completes', () => {
    mockSearchParams = new URLSearchParams('code=c&state=s')
    mockComplete.mockReturnValue(new Promise(() => {}))
    renderInLocale(<SocialSignInReturn provider='acme-id' />, 'en')

    expect(screen.getByText('Signing you in with Acme ID...')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Loading...')
  })

  it("hands the provider's whole answer to the BFF once, also when Strict Mode runs the effect twice", async () => {
    await returnWith('code=c&state=s&scope=email', signedIn, { strict: true })

    expect(mockComplete).toHaveBeenCalledTimes(1)
    expect(mockComplete).toHaveBeenCalledWith({
      provider: 'acme-id',
      params: { code: 'c', state: 's', scope: 'email' },
    })
  })

  it('signed in, goes where the sign-in started from asked, once, saying so', async () => {
    rememberSocialSignInReturnTo('/checkout')

    await returnWith('code=c&state=s', signedIn)

    expect(addToast).toHaveBeenCalledWith({
      type: 'success',
      children: 'You have been logged in successfully.',
    })
    expect(mockReplace).toHaveBeenCalledWith('/checkout')
    expect(sessionStorage.length).toBe(0)
  })

  it('refused, keeps where to go: a reload of the page that then signs in still goes there', async () => {
    rememberSocialSignInReturnTo('/checkout')

    const failed = await returnWith('code=c&state=s', {
      success: false,
      error: new Error('503'),
    })
    failed.unmount()
    await returnWith('code=c&state=s', signedIn)

    expect(mockReplace).toHaveBeenCalledWith('/checkout')
  })

  it('signed in without a page to return to, goes to the account', async () => {
    await returnWith('code=c&state=s', signedIn)

    expect(mockReplace).toHaveBeenCalledWith('/account')
  })

  it.each([
    [
      409,
      'en',
      'An account with this email address already exists. Please sign in the way you did before.',
    ],
    [
      409,
      'de',
      'Für diese E-Mail-Adresse gibt es bereits ein Konto. Bitte melden Sie sich so an wie beim letzten Mal.',
    ],
    [
      400,
      'en',
      'Signing in with Acme ID did not work. Please try again or sign in with your email address.',
    ],
    [
      401,
      'de',
      'Die Anmeldung mit Acme ID hat nicht geklappt. Bitte versuchen Sie es erneut oder melden Sie sich mit Ihrer E-Mail-Adresse an.',
    ],
  ] as const)(
    'refused with %s, says why (%s) in an alert region mounted before',
    async (status, locale, message) => {
      mockSearchParams = new URLSearchParams('code=c&state=s')
      let settle!: (answer: unknown) => void
      mockComplete.mockReturnValue(new Promise((resolve) => (settle = resolve)))
      renderInLocale(<SocialSignInReturn provider='acme-id' />, locale)
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent('')

      await act(async () => settle(refused(status)))

      expect(screen.getByRole('alert')).toBe(alert)
      expect(alert).toHaveTextContent(message)
      expect(screen.queryByText(/Signing you in/)).not.toBeInTheDocument()
      expect(mockReplace).not.toHaveBeenCalled()
    }
  )

  it('says too many requests when the BFF limits them', async () => {
    await returnWith('code=c&state=s', {
      success: false,
      error: new RateLimitError(),
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Too many requests. Please wait a moment and try again.'
    )
  })

  it('refused, links back to sign-in, keeping where it should return to', async () => {
    rememberSocialSignInReturnTo('/checkout')

    await returnWith('error=access_denied&state=s', refused(401))

    expect(
      screen.getByRole('link', { name: 'Back to Sign In' })
    ).toHaveAttribute('href', '/sign-in?returnTo=%2Fcheckout')
  })

  it('breaks no axe rule, refused', async () => {
    const { container } = await returnWith('code=c&state=s', refused(409))

    await expectNoAxeViolations(container)
  })
})

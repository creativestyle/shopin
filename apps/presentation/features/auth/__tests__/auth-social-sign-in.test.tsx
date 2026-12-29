import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SocialProvider } from '@core/contracts/auth/social-sign-in'
import { renderInLocale } from '@/test-utils/intl'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SocialSignIn } from '../auth-social-sign-in'
import { openProviderPage } from '../lib/provider-page'
import { readSocialSignInReturnTo } from '../lib/social-sign-in-return-to'

jest.unmock('next-intl')

let mockProviders: SocialProvider[] | undefined
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { socialProviders: mockProviders } }),
}))
let mockSearchParams = new URLSearchParams()
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSearchParams: () => mockSearchParams,
}))
const mockStart = jest.fn()
jest.mock('../hooks/use-social-sign-in', () => ({
  useStartSocialSignIn: () => ({
    startSocialSignInMutation: { mutateAsync: mockStart },
  }),
}))
jest.mock('../lib/provider-page', () => ({ openProviderPage: jest.fn() }))

const PROVIDERS: SocialProvider[] = [
  { id: 'acme-id', name: 'Acme ID', logo: 'data:image/svg+xml,%3Csvg/%3E' },
  { id: 'other', name: 'Other' },
]

/** A promise the test settles: the start answer while the button shows it is busy. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

describe('SocialSignIn', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockProviders = PROVIDERS
    mockSearchParams = new URLSearchParams()
    sessionStorage.clear()
  })

  it.each([
    ['none declared', []],
    ['a store config from before providers were declared', undefined],
  ])('shows nothing with %s', (_, providers) => {
    mockProviders = providers
    const { container } = renderInLocale(<SocialSignIn />, 'en')

    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    ['en', 'Continue with Acme ID', 'Continue with Other'],
    ['de', 'Weiter mit Acme ID', 'Weiter mit Other'],
  ] as const)(
    'names a button after each declared provider, in their order (%s)',
    (locale, first, second) => {
      renderInLocale(<SocialSignIn />, locale)

      expect(
        screen.getAllByRole('button').map((button) => button.textContent)
      ).toEqual([first, second])
    }
  )

  it("sends the shopper to the provider's page from the BFF, remembering where the sign-in should return to", async () => {
    mockSearchParams = new URLSearchParams('returnTo=%2Fcheckout')
    mockStart.mockResolvedValue({
      success: true,
      data: { url: 'mock-auth/consent?state=s' },
    })
    renderInLocale(<SocialSignIn />, 'en')

    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Acme ID' })
    )

    expect(mockStart).toHaveBeenCalledWith('acme-id')
    expect(openProviderPage).toHaveBeenCalledWith('mock-auth/consent?state=s')
    expect(readSocialSignInReturnTo()).toBe('/checkout')
  })

  it("returns where its caller says, before the page's own returnTo", async () => {
    mockSearchParams = new URLSearchParams('returnTo=%2Fcart')
    mockStart.mockResolvedValue({
      success: true,
      data: { url: 'https://p.example/' },
    })
    renderInLocale(<SocialSignIn returnTo='/checkout/billing' />, 'en')

    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Other' })
    )

    expect(readSocialSignInReturnTo()).toBe('/checkout/billing')
  })

  it.each([
    [
      'en',
      'By continuing with a provider, you accept the terms and conditions and confirm that you have been informed about the privacy policy.',
      'terms and conditions',
      'privacy policy',
    ],
    [
      'de',
      'Wenn Sie mit einem Anbieter fortfahren, akzeptieren Sie die AGB und bestätigen, auf die Datenschutzerklärung hingewiesen worden zu sein.',
      'AGB',
      'Datenschutzerklärung',
    ],
  ] as const)(
    'at sign-up names the terms and the privacy policy beside the buttons (%s)',
    (locale, sentence, terms, privacy) => {
      renderInLocale(<SocialSignIn terms />, locale)

      expect(
        screen.getByText(
          (_, element) =>
            element?.tagName === 'P' && element.textContent === sentence
        )
      ).toBeVisible()
      expect(screen.getByRole('link', { name: terms })).toHaveAttribute(
        'href',
        '/terms'
      )
      expect(screen.getByRole('link', { name: privacy })).toHaveAttribute(
        'href',
        '/privacy'
      )
    }
  )

  it('names no terms at sign-in', () => {
    renderInLocale(<SocialSignIn />, 'en')

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('starts from the keyboard, once however often it is pressed, and says it is busy', async () => {
    const answer = deferred<unknown>()
    mockStart.mockReturnValue(answer.promise)
    const user = userEvent.setup()
    renderInLocale(<SocialSignIn />, 'en')

    await user.tab()
    await user.keyboard('{Enter}')
    const busy = screen.getByRole('button', {
      name: 'Continuing with Acme ID...',
    })
    expect(busy).toHaveFocus()
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    expect(
      screen.getByRole('button', { name: 'Continue with Other' })
    ).toHaveAttribute('aria-disabled', 'true')
    expect(busy).not.toBeDisabled()
    await user.keyboard('{Enter}')
    await user.click(
      screen.getByRole('button', { name: 'Continue with Other' })
    )

    await act(async () =>
      answer.resolve({ success: true, data: { url: 'https://p.example/' } })
    )
    expect(mockStart).toHaveBeenCalledTimes(1)
  })

  it('says a refused start in an alert region mounted before, and offers the buttons again', async () => {
    mockStart.mockResolvedValue({ success: false, error: new Error('503') })
    renderInLocale(<SocialSignIn />, 'en')
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('')

    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Acme ID' })
    )

    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toHaveTextContent(
      'Signing in with Acme ID is not available right now.'
    )
    expect(openProviderPage).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Continue with Acme ID' })
    ).not.toHaveAttribute('aria-disabled')
  })

  it('says too many requests when the BFF limits them', async () => {
    mockStart.mockResolvedValue({ success: false, error: new RateLimitError() })
    renderInLocale(<SocialSignIn />, 'en')

    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Other' })
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Too many requests. Please wait a moment and try again.'
    )
  })

  it('works again when the shopper comes back to the page from the browser cache', async () => {
    mockStart.mockResolvedValue({
      success: true,
      data: { url: 'https://p.example/' },
    })
    renderInLocale(<SocialSignIn />, 'en')
    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Other' })
    )
    expect(
      screen.getByRole('button', { name: 'Continuing with Other...' })
    ).toHaveAttribute('aria-disabled', 'true')

    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted: true })
      )
    })

    expect(
      screen.getByRole('button', { name: 'Continue with Other' })
    ).not.toHaveAttribute('aria-disabled')
  })

  it('breaks no axe rule, with a refusal shown', async () => {
    mockStart.mockResolvedValue({ success: false, error: new Error('503') })
    const { container } = renderInLocale(<SocialSignIn />, 'en')
    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with Other' })
    )

    await expectNoAxeViolations(container)
  })
})

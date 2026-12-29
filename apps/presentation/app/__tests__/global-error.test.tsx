/**
 * GlobalError is the root-level Next.js error boundary rendered when an
 * unhandled exception reaches the top of the App Router tree. It renders its
 * own <html>/<body> because the root layout.tsx is a bare fragment. Tests verify
 * that it shows a user-friendly message in the page's language and provides a
 * retry() that fetches the page again. The error digest is intentionally NOT
 * displayed (it is a server-side correlation ID with no value to end-users).
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import { listLocales, type SupportedLocale } from '@config/constants'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { SITE_NAME } from '@/features/seo/site-metadata'
import GlobalError from '../global-error'

let mockPathname = '/'
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }))

// The page brings its own <html>: rendered as the whole document, as the browser shows it
const renderPage = (page: React.ReactElement) =>
  render(page, { container: document })

describe('GlobalError', () => {
  const mockRetry = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    mockPathname = '/'
  })

  it('renders the error heading', () => {
    renderPage(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    expect(screen.getByRole('heading')).toHaveTextContent(
      'Something went wrong'
    )
  })

  it('does not display the error digest (server-side correlation ID, not user-facing)', () => {
    const error = Object.assign(new Error('boom'), { digest: 'abc-123' })
    renderPage(
      <GlobalError
        error={error}
        retry={mockRetry}
      />
    )
    expect(screen.queryByText(/abc-123/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Error ID/)).not.toBeInTheDocument()
  })

  it('renders a "Try again" button', () => {
    renderPage(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    expect(
      screen.getByRole('button', { name: /try again/i })
    ).toBeInTheDocument()
  })

  it('calls retry() when the "Try again" button is clicked', async () => {
    const user = userEvent.setup()
    renderPage(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(mockRetry).toHaveBeenCalledTimes(1)
  })

  it('says that it is trying again and ignores presses until the retry is done', async () => {
    const user = userEvent.setup()
    // The boundary's retry() ends with the new render; here, with this promise
    let finish = () => {}
    mockRetry.mockReturnValueOnce(
      new Promise<void>((resolve) => (finish = resolve))
    )
    renderPage(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    const button = screen.getByRole('button')

    await user.click(button)
    expect(button).toHaveTextContent('Trying again...')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('Trying again...')
    await user.click(button)
    expect(mockRetry).toHaveBeenCalledTimes(1)

    await act(async () => finish())
    expect(button).toHaveTextContent('Try again')
    expect(button).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('gives the button the focus, described by the heading, also after a failed retry mounted the page anew', async () => {
    const user = userEvent.setup()
    const page = (key: string) => (
      <GlobalError
        key={key}
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    const { rerender } = renderPage(page('first'))
    const pressed = screen.getByRole('button')
    await user.keyboard('{Enter}')
    expect(mockRetry).toHaveBeenCalledTimes(1)

    rerender(page('failed again'))
    expect(screen.getByRole('button')).not.toBe(pressed)
    expect(screen.getByRole('button')).toHaveFocus()
    expect(screen.getByRole('button')).toHaveAccessibleDescription(
      enUS.common.errors.internalServerError
    )
  })

  it('hands the focus to the main content once a retry loads the page', async () => {
    const user = userEvent.setup()
    const { rerender } = renderPage(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    await user.click(screen.getByRole('button'))

    rerender(
      <html>
        <body>
          <main
            id={MAIN_CONTENT_ID}
            tabIndex={-1}
          />
        </body>
      </html>
    )
    expect(screen.getByRole('main')).toHaveFocus()
  })
})

describe('GlobalError language', () => {
  const messages: Record<SupportedLocale, typeof enUS> = {
    'en-US': enUS,
    'de-DE': deDE,
  }
  const pages: [string, SupportedLocale][] = [
    ['/', 'en-US'],
    ['/c/shirts', 'en-US'],
    // Starts like a language prefix, but is a page of the default language
    ['/design', 'en-US'],
    ...listLocales().flatMap(
      ({ urlPrefix, language }): [string, SupportedLocale][] => [
        [`/${urlPrefix}`, language],
        [`/${urlPrefix}/c/shirts`, language],
      ]
    ),
  ]
  const originalFetch = global.fetch

  // The BFF is down: no translation can be loaded
  beforeEach(() => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'))
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it.each(pages)(
    'shows the texts of the locale file at %s, in a document marked as %s, without loading anything',
    async (pathname, language) => {
      const user = userEvent.setup()
      mockPathname = pathname
      let finish = () => {}
      renderPage(
        <GlobalError
          error={new Error('boom')}
          retry={() => new Promise<void>((resolve) => (finish = resolve))}
        />
      )

      const { common } = messages[language]
      const title = common.errors.internalServerError
      expect(document.documentElement).toHaveAttribute('lang', language)
      expect(document.title).toBe(`${title} | ${SITE_NAME}`)
      expect(screen.getByRole('heading')).toHaveTextContent(title)
      expect(screen.getByRole('button')).toHaveAccessibleName(common.retry)
      await user.click(screen.getByRole('button'))
      expect(screen.getByRole('button')).toHaveAccessibleName(common.retrying)
      expect(screen.getByRole('status')).toHaveTextContent(common.retrying)
      expect(global.fetch).not.toHaveBeenCalled()
      // React carries a pending action over to the next test
      await act(async () => finish())
    }
  )
})

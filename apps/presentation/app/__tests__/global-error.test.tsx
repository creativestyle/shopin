/**
 * GlobalError is the root-level Next.js error boundary rendered when an
 * unhandled exception reaches the top of the App Router tree. It must render
 * its own <html>/<body> because the root layout.tsx is a bare fragment, so
 * RootFallbackShell is mocked here to avoid the jsdom <html>-in-<div> warning.
 * Tests verify that the component shows a user-friendly message and provides
 * a retry() that fetches the page again. The error digest is intentionally NOT
 * displayed (it is a server-side correlation ID with no value to end-users).
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import GlobalError from '../global-error'

// RootFallbackShell renders <html><body> which is invalid inside jsdom's <div>
// container. Mock it to a plain fragment so GlobalError's own logic is testable.
jest.mock('../root-fallback-shell', () => ({
  RootFallbackShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

describe('GlobalError', () => {
  const mockRetry = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('renders the error heading', () => {
    render(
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
    render(
      <GlobalError
        error={error}
        retry={mockRetry}
      />
    )
    expect(screen.queryByText(/abc-123/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Error ID/)).not.toBeInTheDocument()
  })

  it('renders a "Try again" button', () => {
    render(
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
    render(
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
    render(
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
    const { rerender } = render(page('first'))
    const pressed = screen.getByRole('button')
    await user.keyboard('{Enter}')
    expect(mockRetry).toHaveBeenCalledTimes(1)

    rerender(page('failed again'))
    expect(screen.getByRole('button')).not.toBe(pressed)
    expect(screen.getByRole('button')).toHaveFocus()
    expect(screen.getByRole('button')).toHaveAccessibleDescription(
      'Something went wrong'
    )
  })

  it('hands the focus to the main content once a retry loads the page', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <GlobalError
        error={new Error('boom')}
        retry={mockRetry}
      />
    )
    await user.click(screen.getByRole('button'))

    rerender(
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
      />
    )
    expect(screen.getByRole('main')).toHaveFocus()
  })
})

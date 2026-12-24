import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useTransition } from 'react'
import { PageErrorState } from '../page-error-state'

const mockRefresh = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react')
  return { ...actual, useTransition: jest.fn(actual.useTransition) }
})

const inMain = (state: React.ReactNode) => (
  <main
    id='main-content'
    tabIndex={-1}
  >
    {state}
  </main>
)

describe('PageErrorState', () => {
  beforeEach(() => {
    mockRefresh.mockClear()
    jest
      .mocked(useTransition)
      .mockImplementation(jest.requireActual('react').useTransition)
  })

  it('announces the message as an alert, followed by a named retry button outside it', () => {
    render(<PageErrorState retryable>Could not load</PageErrorState>)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(/^Could not load$/)
    const retry = screen.getByRole('button', { name: 'common.retry' })
    expect(alert).not.toContainElement(retry)
    expect(retry).toBeEnabled()
    expect(retry).toHaveAttribute('aria-disabled', 'false')
    expect(retry).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('refreshes the page once, inside the transition that drives the pending state', async () => {
    const startTransition = jest.fn()
    jest.mocked(useTransition).mockReturnValue([false, startTransition])
    render(<PageErrorState retryable>Could not load</PageErrorState>)
    const alert = screen.getByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(mockRefresh).not.toHaveBeenCalled()
    // the attempt count moves with the refresh, not at the press
    expect(screen.getByRole('alert')).toBe(alert)
    act(() => startTransition.mock.calls[0][0]())

    expect(startTransition).toHaveBeenCalledTimes(1)
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows the retry in progress and ignores presses while it runs', async () => {
    const startTransition = jest.fn()
    jest.mocked(useTransition).mockReturnValue([true, startTransition])
    render(<PageErrorState retryable>Could not load</PageErrorState>)

    const retry = screen.getByRole('button', { name: 'common.retrying' })
    // not `disabled`: that drops keyboard focus from the button just pressed
    expect(retry).toBeEnabled()
    expect(retry).toHaveAttribute('aria-disabled', 'true')
    expect(retry).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('status')).toHaveTextContent(/^common.retrying$/)
    await userEvent.click(retry)
    expect(startTransition).not.toHaveBeenCalled()
  })

  it('announces the alert again when a retry fails, by mounting it anew', async () => {
    jest
      .mocked(useTransition)
      .mockReturnValue([false, (callback: () => void) => callback()])
    render(<PageErrorState retryable>Could not load</PageErrorState>)
    const before = screen.getByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))

    expect(mockRefresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent(/^Could not load$/)
    expect(screen.getByRole('alert')).not.toBe(before)
  })

  it('offers no retry when trying again cannot help, and leaves focus alone', () => {
    render(
      inMain(<PageErrorState retryable={false}>Bad request</PageErrorState>)
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/^Bad request$/)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).not.toHaveFocus()
  })

  describe('when a retry removes the button', () => {
    beforeEach(() => {
      jest
        .mocked(useTransition)
        .mockReturnValue([false, (callback: () => void) => callback()])
    })

    // Presses retry and renders its pending state, as the real transition does before the outcome.
    const retryUntilPending = async (
      rerender: (ui: React.ReactNode) => void
    ) => {
      await userEvent.click(
        screen.getByRole('button', { name: 'common.retry' })
      )
      jest.mocked(useTransition).mockReturnValue([true, jest.fn()])
      rerender(
        inMain(<PageErrorState retryable>Could not load</PageErrorState>)
      )
      jest.mocked(useTransition).mockReturnValue([false, jest.fn()])
    }

    it('moves focus to the main content when the page loads', async () => {
      const { rerender } = render(
        inMain(<PageErrorState retryable>Could not load</PageErrorState>)
      )
      await retryUntilPending(rerender)

      rerender(inMain(null))

      expect(screen.getByRole('main')).toHaveFocus()
    })

    it('moves focus to the main content when the error turns final', async () => {
      const { rerender } = render(
        inMain(<PageErrorState retryable>Could not load</PageErrorState>)
      )
      await retryUntilPending(rerender)

      rerender(
        inMain(<PageErrorState retryable={false}>Bad request</PageErrorState>)
      )

      expect(screen.getByRole('main')).toHaveFocus()
    })

    it('leaves focus where the shopper moved it during the retry', async () => {
      const page = (state: React.ReactNode) => (
        <>
          <input aria-label='Search' />
          {inMain(state)}
        </>
      )
      const { rerender } = render(
        page(<PageErrorState retryable>Could not load</PageErrorState>)
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'common.retry' })
      )
      screen.getByRole('textbox', { name: 'Search' }).focus()

      rerender(page(null))

      expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus()
    })

    it('leaves focus alone when a failed retry is followed by leaving the page', async () => {
      // a fresh element each render, so React does not skip the re-render
      const state = () => (
        <PageErrorState retryable>Could not load</PageErrorState>
      )
      const { rerender } = render(inMain(state()))
      await userEvent.click(
        screen.getByRole('button', { name: 'common.retry' })
      )
      jest.mocked(useTransition).mockReturnValue([true, jest.fn()])
      rerender(inMain(state()))
      jest.mocked(useTransition).mockReturnValue([false, jest.fn()])
      rerender(inMain(state()))

      rerender(inMain(null))

      expect(screen.getByRole('main')).not.toHaveFocus()
    })
  })

  it("retries through an error boundary's retry when given one, not by refreshing the route", async () => {
    const retry = jest.fn()
    render(
      <PageErrorState
        retryable
        retry={retry}
      >
        Could not load
      </PageErrorState>
    )
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})

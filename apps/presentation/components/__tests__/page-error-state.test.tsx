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

  it('offers no retry when trying again cannot help', () => {
    render(<PageErrorState retryable={false}>Bad request</PageErrorState>)

    expect(screen.getByRole('alert')).toHaveTextContent(/^Bad request$/)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

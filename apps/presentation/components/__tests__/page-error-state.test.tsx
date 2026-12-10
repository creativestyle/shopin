import { render, screen } from '@testing-library/react'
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
    render(<PageErrorState>Could not load</PageErrorState>)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(/^Could not load$/)
    const retry = screen.getByRole('button', { name: 'common.retry' })
    expect(alert).not.toContainElement(retry)
    expect(retry).toBeEnabled()
    expect(retry).toHaveAttribute('aria-busy', 'false')
  })

  it('refreshes the page once, inside the transition that drives the pending state', async () => {
    const startTransition = jest.fn()
    jest.mocked(useTransition).mockReturnValue([false, startTransition])
    render(<PageErrorState>Could not load</PageErrorState>)

    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(mockRefresh).not.toHaveBeenCalled()
    startTransition.mock.calls[0][0]()

    expect(startTransition).toHaveBeenCalledTimes(1)
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows the retry in progress and ignores presses while it runs', async () => {
    jest.mocked(useTransition).mockReturnValue([true, jest.fn()])
    render(<PageErrorState>Could not load</PageErrorState>)

    const retry = screen.getByRole('button', { name: 'common.retry' })
    expect(retry).toBeDisabled()
    expect(retry).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(retry)
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})

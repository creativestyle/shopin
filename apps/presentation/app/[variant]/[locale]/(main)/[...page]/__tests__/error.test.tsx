import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectNoAxeViolations } from '@/test-utils/axe'
import ContentPageError from '../error'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}))

describe('content page error', () => {
  it('names the page as not available, says what went wrong and retries through the boundary', async () => {
    const retry = jest.fn()
    const { container } = render(
      <ContentPageError
        error={new Error('503')}
        retry={retry}
      />
    )
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'common.pageLoadErrorTitle',
      })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'common.errors.internalServerError'
    )
    await userEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    await expectNoAxeViolations(container)
  })
})

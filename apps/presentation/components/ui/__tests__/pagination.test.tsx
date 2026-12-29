import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Pagination } from '../pagination'

const onPage = jest.fn()

function Pages({ from }: { from: number }) {
  const [page, setPage] = useState(from)
  return (
    <Pagination
      currentPage={page}
      totalPages={3}
      onPaginationChange={(next) => {
        onPage(next)
        setPage(next)
      }}
    />
  )
}

describe('Pagination', () => {
  beforeEach(() => onPage.mockClear())

  it.each([
    ['Next', 'pagination.nextPage', 2, 3],
    ['Previous', 'pagination.previousPage', 2, 1],
  ])(
    'keeps the focus on %s at the end, disabled, and ignores another press',
    async (_button, name, from, end) => {
      const user = userEvent.setup()
      render(<Pages from={from} />)
      const button = screen.getByRole('button', { name })
      expect(button).toHaveAttribute('aria-disabled', 'false')

      await user.click(button)

      expect(onPage).toHaveBeenLastCalledWith(end)
      expect(button).toHaveFocus()
      expect(button).toHaveAttribute('aria-disabled', 'true')
      // The disabled attribute would drop the focus in a browser; jsdom keeps it
      expect(button).toBeEnabled()

      await user.click(button)
      await user.keyboard('{Enter}')
      expect(onPage).toHaveBeenCalledTimes(1)
    }
  )
})

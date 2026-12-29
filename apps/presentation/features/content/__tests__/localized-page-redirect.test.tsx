import { render, screen } from '@testing-library/react'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { LocalizedPageRedirect } from '../localized-page-redirect'

const mockReplace = jest.fn()

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useRouter: () => ({ replace: mockReplace }),
}))

describe('LocalizedPageRedirect', () => {
  beforeEach(() => {
    mockReplace.mockClear()
    window.history.replaceState(null, '', '/de/about?utm_source=news#team')
  })

  it("goes to this locale's page with the query and hash of the address", () => {
    render(<LocalizedPageRedirect href='/de/ueber-uns' />)
    expect(mockReplace).toHaveBeenCalledWith(
      '/de/ueber-uns?utm_source=news#team'
    )
  })

  it('links to the page for a browser that does not move on', async () => {
    const { container } = render(<LocalizedPageRedirect href='/de/ueber-uns' />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'common.pageMovedTitle' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'common.pageMovedLink' })
    ).toHaveAttribute('href', '/de/ueber-uns')
    await expectNoAxeViolations(container)
  })
})

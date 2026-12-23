import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MouseEvent, ReactNode } from 'react'
import { MyDataNavigation } from '../my-data-navigation'

let mockSegment: string | null = null
jest.mock('next/navigation', () => ({
  useSelectedLayoutSegment: () => mockSegment,
}))

// A click that would navigate changes nothing until the route does
jest.mock('@/lib/navigation', () => ({
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string
    children: ReactNode
  }) => (
    <a
      href={href}
      onClick={(event: MouseEvent) => event.preventDefault()}
      {...props}
    >
      {children}
    </a>
  ),
}))

const NS = 'account.myAccount'

const navigation = () => (
  <>
    <h1 id='my-data-heading'>My Data</h1>
    <MyDataNavigation labelledBy='my-data-heading' />
  </>
)

const link = (labelKey: string) =>
  screen.getByRole('link', { name: `${NS}.${labelKey}` })
const currentLink = () => screen.getByRole('link', { current: 'page' })

describe('MyDataNavigation', () => {
  beforeEach(() => {
    mockSegment = null
  })

  it('is a navigation named by its heading, with a link to each section and no tabs', () => {
    render(navigation())

    const nav = screen.getByRole('navigation', { name: 'My Data' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((sectionLink) => sectionLink.getAttribute('href'))
    ).toEqual([
      '/account/my-data',
      '/account/my-data/addresses',
      '/account/my-data/change-password',
    ])
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
  })

  it.each([
    [null, 'personalDataLabel'],
    ['addresses', 'addressesLabel'],
    ['change-password', 'changePasswordLabel'],
  ])(
    'marks only the section of the route segment %s as the current page',
    (segment, labelKey) => {
      mockSegment = segment
      render(navigation())

      expect(currentLink()).toBe(link(labelKey))
    }
  )

  it('keeps the current page on the shown section until the route changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(navigation())

    await user.click(link('addressesLabel'))
    await user.keyboard('{ArrowRight}')
    expect(currentLink()).toBe(link('personalDataLabel'))

    mockSegment = 'addresses'
    rerender(navigation())
    expect(currentLink()).toBe(link('addressesLabel'))
  })
})

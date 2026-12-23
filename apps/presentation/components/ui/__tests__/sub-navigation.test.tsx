import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { SubNavigation, SubNavigationLink } from '../sub-navigation'

jest.mock('@/lib/navigation', () => ({
  Link: function MockLink({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode
    href: string
    [key: string]: unknown
  }) {
    return (
      <a
        href={href}
        {...props}
      >
        {children}
      </a>
    )
  },
}))

function renderSubNavigation() {
  return render(
    <>
      <h1 id='section-heading'>My Data</h1>
      <SubNavigation
        aria-labelledby='section-heading'
        className='custom-class'
      >
        <SubNavigationLink href='/personal'>Personal</SubNavigationLink>
        <SubNavigationLink
          href='/addresses'
          current
        >
          Addresses
        </SubNavigationLink>
        <SubNavigationLink href='/password'>Password</SubNavigationLink>
      </SubNavigation>
    </>
  )
}

describe('SubNavigation', () => {
  it('renders a navigation named by aria-labelledby, with the given class', () => {
    renderSubNavigation()

    const navigation = screen.getByRole('navigation', { name: 'My Data' })
    expect(navigation).toHaveAttribute('aria-labelledby', 'section-heading')
    expect(navigation).toHaveClass('custom-class')
  })

  it('renders one list item per link', () => {
    renderSubNavigation()

    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(
      items.map((item) => within(item).getByRole('link').textContent)
    ).toEqual(['Personal', 'Addresses', 'Password'])
  })

  it('marks only the current link as the current page', () => {
    renderSubNavigation()

    expect(screen.getByRole('link', { name: 'Addresses' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    for (const name of ['Personal', 'Password']) {
      expect(screen.getByRole('link', { name })).not.toHaveAttribute(
        'aria-current'
      )
    }
  })
})

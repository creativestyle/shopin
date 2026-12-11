import { render, screen } from '@testing-library/react'
import { NavigationFooter } from '../navigation-footer'

jest.mock('@/components/layout/footer/country-block', () => ({
  CountryBlock: () => null,
}))

describe('NavigationFooter', () => {
  it('links to wishlist, contact and FAQ only', () => {
    render(<NavigationFooter onLinkClick={jest.fn()} />)
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).toEqual(['/wishlist', '/contact', '/faq'])
  })
})

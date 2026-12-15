import { render, screen } from '@testing-library/react'
import { NavigationFooter } from '../navigation-footer'

jest.mock('@/components/layout/footer/country-block', () => ({
  CountryBlock: () => null,
}))

describe('NavigationFooter', () => {
  it('links to no loyalty club or store locator', () => {
    render(<NavigationFooter onLinkClick={jest.fn()} />)
    for (const link of screen.getAllByRole('link')) {
      // Links to features no shop can configure yet: the loyalty club and the store locator.
      expect(link.getAttribute('href')).not.toMatch(/^\/(shopinclub|stores)$/)
    }
  })
})

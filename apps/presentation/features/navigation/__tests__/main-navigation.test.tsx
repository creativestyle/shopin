import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MainNavigation } from '../components/main-navigation'
import { navigationItems } from '@/test-utils/navigation'
import { expectNoAxeViolations } from '@/test-utils/axe'

describe('MainNavigation', () => {
  it('has no accessibility violations with a panel open', async () => {
    render(<MainNavigation items={navigationItems} />)

    await userEvent.hover(screen.getByRole('link', { name: 'Women' }))
    await screen.findByRole('link', { name: 'Dresses' })

    await expectNoAxeViolations(document.body)
  })

  it('shows the featured product’s real amount in a currency without decimals', async () => {
    const items = navigationItems.map((item) =>
      item.featuredProduct
        ? {
            ...item,
            featuredProduct: {
              ...item.featuredProduct,
              price: {
                regularPriceInCents: 1200,
                currency: 'JPY',
                fractionDigits: 0,
              },
            },
          }
        : item
    )
    render(<MainNavigation items={items} />)

    await userEvent.hover(screen.getByRole('link', { name: 'Women' }))

    expect(await screen.findByText('¥1,200')).toBeVisible()
  })
})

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
})

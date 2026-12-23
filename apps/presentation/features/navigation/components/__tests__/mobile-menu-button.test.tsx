import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MobileMenuButton } from '../mobile-menu-button'
import { navigationItems } from '@/test-utils/navigation'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))

describe('MobileMenuButton', () => {
  it.each([
    ['en', 'Toggle mobile menu', 'Go back'],
    ['de', 'Mobile Menü umschalten', 'Zurück'],
  ] as const)(
    'announces the dialog it opens and names its back button in %s',
    async (locale, menuName, backName) => {
      const user = userEvent.setup()
      const { container } = renderInLocale(
        <MobileMenuButton navigationItems={{ items: navigationItems }} />,
        locale
      )

      const menuButton = screen.getByRole('button', { name: menuName })
      expect(menuButton).toHaveAttribute('aria-haspopup', 'dialog')
      await expectNoAxeViolations(container)
      await user.click(menuButton)

      await user.click(screen.getByRole('button', { name: 'Women' }))
      expect(screen.getByRole('button', { name: backName })).toBeVisible()
      await expectNoAxeViolations(screen.getByRole('dialog'))
    }
  )
})

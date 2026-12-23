import { screen } from '@testing-library/react'
import { Header } from '../header'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderWithQueryClient } from '@/test-utils/render'

jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))
jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({ isLoggedIn: false, isLoading: false }),
}))
jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: null, isLoading: false, error: null }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ itemCount: 0, productKeys: new Set() }),
}))
let signIn = true
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { signIn } }),
}))
// The navigation entry points are async Server Components, which a client render cannot await: they render their
// client parts with the navigation test data instead.
jest.mock('@/features/navigation/navigation-desktop', () => {
  const { MainNavigation } = jest.requireActual(
    '@/features/navigation/components/main-navigation'
  )
  const { navigationItems } = jest.requireActual('@/test-utils/navigation')
  return {
    NavigationDesktop: () => <MainNavigation items={navigationItems} />,
  }
})
jest.mock('@/features/navigation/navigation-mobile-menu', () => {
  const { MobileMenuButton } = jest.requireActual(
    '@/features/navigation/components/mobile-menu-button'
  )
  const { navigationItems } = jest.requireActual('@/test-utils/navigation')
  return {
    NavigationMobileMenu: () => (
      <MobileMenuButton navigationItems={{ items: navigationItems }} />
    ),
  }
})

describe('Header', () => {
  beforeEach(() => {
    signIn = true
  })

  it('has no accessibility violations', async () => {
    const { container } = renderWithQueryClient(await Header())

    await expectNoAxeViolations(container)
  })

  it('links to the account on phone and desktop', async () => {
    renderWithQueryClient(await Header())

    expect(
      screen.getAllByRole('link', { name: 'userMenu.account' })
    ).toHaveLength(2)
  })

  it('links to no account in a shop without sign-in', async () => {
    signIn = false
    const { container } = renderWithQueryClient(await Header())

    expect(
      screen.queryByRole('link', { name: 'userMenu.account' })
    ).not.toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})

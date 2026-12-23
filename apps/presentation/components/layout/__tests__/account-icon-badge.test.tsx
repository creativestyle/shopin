import { screen } from '@testing-library/react'
import { MobileAccountLink } from '../mobile-account-link'
import { UserMenuWrapper } from '../user-menu-wrapper'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))
const mockUseCustomer = jest.fn()
jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => mockUseCustomer(),
}))
jest.mock('@/features/cart/cart-badge', () => ({ CartBadge: () => null }))
jest.mock('@/features/wishlist/wishlist-badge', () => ({
  WishlistBadge: () => null,
}))
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { signIn: true } }),
}))

describe('AccountIconBadge', () => {
  beforeEach(() => {
    mockUseCustomer.mockReturnValue({ isLoggedIn: true, isLoading: false })
  })

  it.each([
    ['en', 'Account Signed in'],
    ['de', 'Konto Angemeldet'],
  ] as const)(
    'adds the signed-in state to the account links in %s',
    async (locale, name) => {
      const { container } = renderInLocale(
        <>
          <MobileAccountLink label={name.split(' ')[0]} />
          <UserMenuWrapper />
        </>,
        locale
      )

      expect(screen.getAllByRole('link', { name })).toHaveLength(2)
      await expectNoAxeViolations(container)
    }
  )

  it('names the account link alone for a guest', () => {
    mockUseCustomer.mockReturnValue({ isLoggedIn: false, isLoading: false })
    renderInLocale(<MobileAccountLink label='Account' />, 'en')

    expect(screen.getByRole('link', { name: 'Account' })).toBeInTheDocument()
  })
})

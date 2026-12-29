import { render, screen, within } from '@testing-library/react'
import { AccountNavigation } from '../account-navigation'
import { AccountOverview } from '../account-overview'

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) => `${ns}.${key}`,
}))

let mockPathname = '/account/orders'
jest.mock('@/lib/navigation', () => ({
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string
    children: React.ReactNode
  }) => (
    <a
      href={href}
      {...props}
    >
      {children}
    </a>
  ),
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => mockPathname,
}))

jest.mock('@/features/auth/auth-logout-button', () => ({
  LogoutButton: () => <button type='button'>logout</button>,
}))

jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({
    customer: { firstName: 'Ada', email: 'ada@example.com' },
    isLoading: false,
  }),
}))

const policy = {
  windowDays: 14,
  cost: { regularPriceInCents: 0, currency: 'EUR' },
}
let returns: typeof policy | null = policy
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { returns } }),
}))

beforeEach(() => {
  returns = policy
  mockPathname = '/account/orders'
})

const navigation = () =>
  screen.getByRole('navigation', {
    name: 'account.myAccount.navigationAriaLabel',
  })
const returnsLink = () =>
  within(navigation()).queryByRole('link', {
    name: 'account.myAccount.returnsLabel',
  })

describe('AccountNavigation', () => {
  it("links to the customer's returns while returns are on", () => {
    render(<AccountNavigation activePage='orders' />)

    expect(returnsLink()).toHaveAttribute(
      'href',
      '/account/orders?withReturns=true'
    )
    expect(returnsLink()).not.toHaveAttribute('aria-current')
    expect(
      within(navigation()).getByRole('link', {
        name: 'account.myAccount.ordersLabel',
      })
    ).toHaveAttribute('aria-current', 'page')
  })

  it('marks the returns link as the current page on the list filtered by returns', () => {
    render(<AccountNavigation activePage='returns' />)

    expect(returnsLink()).toHaveAttribute('aria-current', 'page')
    expect(
      within(navigation()).getByRole('link', {
        name: 'account.myAccount.ordersLabel',
      })
    ).not.toHaveAttribute('aria-current')
  })

  it.each([
    ['orders', '/account/orders/order-1', 'ordersLabel'],
    ['my-data', '/account/my-data/addresses', 'myDataLabel'],
  ])(
    'marks the %s link as the section, not the page, on %s below it',
    (activePage, pathname, labelKey) => {
      mockPathname = pathname

      render(<AccountNavigation activePage={activePage} />)

      expect(
        within(navigation()).getByRole('link', {
          name: `account.myAccount.${labelKey}`,
        })
      ).toHaveAttribute('aria-current', 'true')
      expect(
        within(navigation()).queryByRole('link', { current: 'page' })
      ).not.toBeInTheDocument()
    }
  )

  it('marks the my-data link as the page on My Data itself', () => {
    mockPathname = '/account/my-data'

    render(<AccountNavigation activePage='my-data' />)

    expect(
      within(navigation()).getByRole('link', { current: 'page' })
    ).toHaveAccessibleName('account.myAccount.myDataLabel')
  })

  it('shows no returns link while returns are off', () => {
    returns = null

    render(<AccountNavigation activePage='orders' />)

    expect(returnsLink()).not.toBeInTheDocument()
  })
})

describe('AccountOverview', () => {
  const card = () =>
    screen.queryByRole('link', { name: /account\.myAccount\.returnsLabel/ })

  it('links to the returns from the overview while returns are on', () => {
    render(<AccountOverview />)

    expect(card()).toHaveAttribute('href', '/account/orders?withReturns=true')
  })

  it('shows no returns card while returns are off', () => {
    returns = null

    render(<AccountOverview />)

    expect(card()).not.toBeInTheDocument()
  })
})

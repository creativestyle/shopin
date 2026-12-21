import { render } from '@testing-library/react'
import { AccountOverview } from '../account-overview'
import { LastOrderSummary } from '@/features/order-history/last-order-summary'
import { expectNoAxeViolations } from '@/test-utils/axe'

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  usePathname: () => '/account',
  useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({
    customer: { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
    isLoading: false,
  }),
}))
jest.mock('@/features/auth/hooks/use-logout', () => ({
  useLogout: () => ({ handleLogout: jest.fn(), isLoggingOut: false }),
}))
// Returns on: the overview shows every card, the returns card included
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({
    storeConfig: {
      returns: {
        windowDays: 14,
        cost: { regularPriceInCents: 0, currency: 'EUR' },
      },
    },
  }),
}))
jest.mock('@/features/order-history/hooks/use-orders', () => ({
  useOrders: () => ({
    isLoading: false,
    orders: [
      {
        id: 'order-1',
        orderNumber: '10001',
        createdAt: '2026-12-01T10:00:00.000Z',
        orderState: 'Open',
        grandTotal: {
          regularPriceInCents: 3600,
          currency: 'EUR',
          fractionDigits: 2,
        },
        currency: 'EUR',
        itemCount: 3,
        lineItemImages: [{ url: '/shirt.jpg', alt: 'Shirt' }],
      },
    ],
  }),
}))

describe('AccountOverview', () => {
  it('has no accessibility violations with the last order shown', async () => {
    const { container } = render(
      <AccountOverview orderSlot={<LastOrderSummary />} />
    )

    await expectNoAxeViolations(container)
  })
})

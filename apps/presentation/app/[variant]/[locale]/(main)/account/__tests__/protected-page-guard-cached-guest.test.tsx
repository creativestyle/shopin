import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customerKeys } from '@/features/customer/customer-keys'
import { ProtectedPageGuard } from '../protected-page-guard'

const mockPush = jest.fn()
const mockGetCurrentCustomer = jest.fn()

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSearchParams: () => new URLSearchParams(),
}))

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/account',
}))

jest.mock('@/features/customer/hooks/use-customer-service', () => ({
  useCustomerService: () => ({
    customerService: { getCurrentCustomer: mockGetCurrentCustomer },
  }),
}))

/** The guard on a page the server rendered for a customer, over a guest the browser cached before. */
function renderOverCachedGuest() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(customerKeys.me(), null)
  render(
    <QueryClientProvider client={queryClient}>
      <ProtectedPageGuard
        redirectTo='/sign-in'
        isVerifiedOnServer
      >
        <p>account content</p>
      </ProtectedPageGuard>
    </QueryClientProvider>
  )
}

describe('ProtectedPageGuard over a guest the browser cached before', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('reads the customer again, and stays on the page when someone signed in since (another tab): no bounce to sign-in', async () => {
    mockGetCurrentCustomer.mockResolvedValue({
      id: 'customer-1',
      email: 'ada@example.com',
    })
    renderOverCachedGuest()

    await waitFor(() => expect(mockGetCurrentCustomer).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('account content')).toBeInTheDocument()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('sends a guest the fresh read confirms to sign-in', async () => {
    mockGetCurrentCustomer.mockResolvedValue(null)
    renderOverCachedGuest()

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/sign-in?returnTo=%2Faccount')
    )
    expect(mockGetCurrentCustomer).toHaveBeenCalledTimes(1)
  })
})

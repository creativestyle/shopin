import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customerKeys } from '@/features/customer/customer-keys'
import { AuthPageGuard } from '../auth-page-guard'

const mockPush = jest.fn()
const mockGetCurrentCustomer = jest.fn()

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSearchParams: () => new URLSearchParams(),
}))

jest.mock('@/lib/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

jest.mock('@/features/customer/hooks/use-customer-service', () => ({
  useCustomerService: () => ({
    customerService: { getCurrentCustomer: mockGetCurrentCustomer },
  }),
}))

/** The guard on a page the server rendered for a guest, over a customer the browser cached before. */
function renderOverCachedCustomer() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(customerKeys.me(), {
    id: 'customer-1',
    email: 'ada@example.com',
  })
  render(
    <QueryClientProvider client={queryClient}>
      <AuthPageGuard isVerifiedOnServer>
        <p>auth content</p>
      </AuthPageGuard>
    </QueryClientProvider>
  )
}

describe('AuthPageGuard over a customer the browser cached before', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('reads the customer again, and stays on the page when nobody is signed in: no bounce back to the account', async () => {
    mockGetCurrentCustomer.mockResolvedValue(null)
    renderOverCachedCustomer()

    await waitFor(() => expect(mockGetCurrentCustomer).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('auth content')).toBeInTheDocument()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('sends a customer the fresh read confirms on to the account', async () => {
    mockGetCurrentCustomer.mockResolvedValue({
      id: 'customer-1',
      email: 'ada@example.com',
    })
    renderOverCachedCustomer()

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/account'))
    expect(mockGetCurrentCustomer).toHaveBeenCalledTimes(1)
  })
})

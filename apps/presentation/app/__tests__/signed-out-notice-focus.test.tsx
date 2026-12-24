import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { CustomerData } from '@/features/customer/customer-data'
import { customerKeys } from '@/features/customer/customer-keys'
import { notifySignedOut } from '@/lib/bff/utils/signed-out'
import { stubObservers } from '@/test-utils/observers'
import { SignedOutNotice } from '../signed-out-notice'

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

// After the sign-out the BFF answers no customer
jest.mock('@/features/customer/hooks/use-customer-service', () => ({
  useCustomerService: () => ({
    customerService: { getCurrentCustomer: async () => null },
  }),
}))

stubObservers()

const NS = 'account.myAccount'

/** The account's contact data in the page's main content, for a signed-in customer, with the notice mounted. */
function renderAccount() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(customerKeys.me(), {
    id: 'customer-1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
  })
  render(
    <QueryClientProvider client={queryClient}>
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
      >
        <CustomerData />
      </main>
      <SignedOutNotice />
    </QueryClientProvider>
  )
}

const main = () => document.getElementById(MAIN_CONTENT_ID)

describe('SignedOutNotice and focus', () => {
  it('hands focus in what the sign-out unmounts (the edit sheet) to the main content, not to the page', async () => {
    renderAccount()
    fireEvent.click(
      screen.getByRole('button', { name: `${NS}.customerData.edit` })
    )
    const firstName = await screen.findByRole('textbox', {
      name: new RegExp(`${NS}.customerData.firstName`),
    })
    act(() => firstName.focus())
    expect(firstName).toHaveFocus()

    act(() => notifySignedOut())

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    await waitFor(() => expect(main()).toHaveFocus())
  })

  it('leaves focus that rests on the page where it is', async () => {
    renderAccount()
    expect(document.activeElement).toBe(document.body)

    act(() => notifySignedOut())

    expect(await screen.findByText(`${NS}.noCustomerData`)).toBeInTheDocument()
    expect(document.activeElement).toBe(document.body)
  })
})

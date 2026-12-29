import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { CustomerResponse } from '@core/contracts/customer/customer'
import { stubObservers } from '@/test-utils/observers'
import { CustomerData } from '../customer-data'

const customer = {
  id: 'customer-1',
  email: 'ada@example.com',
  firstName: 'Ada',
  lastName: 'Lovelace',
} as CustomerResponse
const mockUpdateCustomer = jest.fn()

jest.mock('../customer-use-customer', () => ({
  useCustomer: () => ({ customer, isLoading: false }),
}))

jest.mock('../hooks/use-customer-service', () => ({
  useCustomerService: () => ({
    customerService: { updateCustomer: mockUpdateCustomer },
  }),
}))

jest.mock('@/components/ui/toast', () => ({
  ...jest.requireActual('@/components/ui/toast'),
  addToast: jest.fn(),
}))

stubObservers()

const NS = 'account.myAccount'

function renderCustomerData() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <CustomerData />
    </QueryClientProvider>
  )
  return userEvent.setup()
}

const editButton = () =>
  screen.getByRole('button', { name: `${NS}.customerData.edit` })
const sheet = () =>
  screen.queryByRole('dialog', { name: `${NS}.customerData.title` })

/** Opens the sheet and returns its opener, kept because the open sheet hides the page from queries. */
async function openSheet() {
  const opener = editButton()
  // Like Safari, the click leaves the opener unfocused, so only the explicit restore brings focus back
  fireEvent.click(opener)
  expect(opener).not.toHaveFocus()
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  return opener
}

describe('CustomerData', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('titles its card one level below the section heading', () => {
    renderCustomerData()

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: `${NS}.customerData.title`,
      })
    ).toBeInTheDocument()
  })

  it('returns focus to the edit button when Escape closes the sheet', async () => {
    const user = renderCustomerData()

    const opener = await openSheet()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  it('returns focus to the edit button when the close button closes the sheet', async () => {
    const user = renderCustomerData()

    const opener = await openSheet()
    await user.click(screen.getByRole('button', { name: 'common.close' }))

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  it('returns focus to the edit button when a save closes the sheet', async () => {
    mockUpdateCustomer.mockResolvedValue({ ...customer, firstName: 'Augusta' })
    const user = renderCustomerData()

    const opener = await openSheet()
    const firstName = screen.getByRole('textbox', {
      name: new RegExp(`${NS}.customerData.firstName`),
    })
    await user.clear(firstName)
    await user.type(firstName, 'Augusta')
    await user.click(screen.getByRole('button', { name: `${NS}.save` }))

    await waitFor(() => expect(sheet()).not.toBeInTheDocument())
    expect(mockUpdateCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Augusta' })
    )
    expect(opener).toHaveFocus()
  })
})

import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type {
  AddressesResponse,
  AddressResponse,
} from '@core/contracts/customer/address'
import { addToast } from '@/components/ui/toast'
import { customerKeys } from '../customer-keys'
import { useCustomerAddressOperations } from '../customer-use-customer-address-operations'

const mockDeleteAddress = jest.fn()

jest.mock('../hooks/use-customer-service', () => ({
  useCustomerService: () => ({
    customerService: { deleteAddress: mockDeleteAddress },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

const address = (id: string): AddressResponse => ({
  id,
  firstName: 'Jane',
  lastName: 'Doe',
  streetName: 'Hauptstraße',
  streetNumber: id,
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
})

const addressBook: AddressesResponse = {
  addresses: [address('a'), address('b')],
  defaultShippingAddressId: 'a',
  defaultBillingAddressId: 'b',
  shippingAddressIds: ['a', 'b'],
  billingAddressIds: ['a', 'b'],
}

function renderOperations() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  queryClient.setQueryData(customerKeys.addresses(), addressBook)
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries')
  const { result } = renderHook(() => useCustomerAddressOperations(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
  const cached = () =>
    queryClient.getQueryData<AddressesResponse>(customerKeys.addresses())
  return { result, cached, invalidate }
}

describe('useCustomerAddressOperations: handleDeleteConfirm', () => {
  beforeEach(() => {
    mockDeleteAddress.mockReset()
    jest.mocked(addToast).mockClear()
  })

  it('drops the address from the cached address book before onSuccess, then refetches it', async () => {
    mockDeleteAddress.mockResolvedValue(undefined)
    const { result, cached, invalidate } = renderOperations()
    let atSuccess: AddressesResponse | undefined

    await act(() =>
      result.current.handleDeleteConfirm('a', () => {
        atSuccess = cached()
      })
    )

    expect(atSuccess).toEqual({
      addresses: [address('b')],
      defaultShippingAddressId: undefined,
      defaultBillingAddressId: 'b',
      shippingAddressIds: ['b'],
      billingAddressIds: ['b'],
    })
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: customerKeys.addresses(),
    })
  })

  it('shows the error toast, keeps the address book and skips onSuccess when the delete fails', async () => {
    mockDeleteAddress.mockRejectedValue(new Error('down'))
    const { result, cached, invalidate } = renderOperations()
    const onSuccess = jest.fn()

    await act(() => result.current.handleDeleteConfirm('a', onSuccess))

    // The mutation shows it, whether or not the confirmation is still open
    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'account.myAccount.addresses.deleteError',
    })
    expect(onSuccess).not.toHaveBeenCalled()
    expect(cached()).toEqual(addressBook)
    expect(invalidate).not.toHaveBeenCalled()
  })
})

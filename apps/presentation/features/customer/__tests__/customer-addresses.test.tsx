import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AddressResponse } from '@core/contracts/customer/address'
import { CustomerAddresses } from '../customer-addresses'

// Interpolates values so the address shows up in accessible names
jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, string>) => {
      const fullKey = ns ? `${ns}.${key}` : key
      return values ? `${fullKey} ${Object.values(values).join(' ')}` : fullKey
    },
  useLocale: () => 'en',
}))

// Radix Select in the address form measures itself
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}))

jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { projectCountries: ['DE'] } }),
}))

let mockAddresses: AddressResponse[] = []
let mockDefaultShippingAddressId: string | undefined

jest.mock('../customer-use-customer-addresses', () => ({
  useCustomerAddresses: () => ({
    addresses: mockAddresses,
    defaultShippingAddressId: mockDefaultShippingAddressId,
    defaultBillingAddressId: undefined,
    isLoading: false,
    error: null,
  }),
}))

const mockHandleDeleteConfirm = jest.fn()
const mockHandleUpdateAddress = jest.fn()
let mockIsUpdating = false
let mockIsDeleting = false

jest.mock('../customer-use-customer-address-operations', () => ({
  useCustomerAddressOperations: () => ({
    handleAddAddress: jest.fn(),
    handleUpdateAddress: mockHandleUpdateAddress,
    handleDeleteConfirm: mockHandleDeleteConfirm,
    handleSetDefaultShipping: jest.fn(),
    handleSetDefaultBilling: jest.fn(),
    isAddAddressPending: false,
    isUpdateAddressPending: mockIsUpdating,
    isDeleteAddressPending: mockIsDeleting,
    isSetDefaultShippingPending: false,
    isSetDefaultBillingPending: false,
  }),
}))

jest.mock('../customer-use-customer', () => ({
  useCustomer: () => ({ customer: undefined }),
}))

const NS = 'account.myAccount.addresses'

const address = (id: string, streetName: string): AddressResponse => ({
  id,
  firstName: 'Jane',
  lastName: 'Doe',
  streetName,
  streetNumber: '1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'jane@example.com',
})

const A = address('a', 'Astraße')
const B = address('b', 'Bstraße')
const C = address('c', 'Cstraße')

const deleteButton = (item: AddressResponse) =>
  screen.getByRole('button', {
    name: `${NS}.deleteAriaLabel Jane Doe, ${item.streetName} 1`,
  })

const editButton = (item: AddressResponse) =>
  screen.getByRole('button', {
    name: `${NS}.editAriaLabel Jane Doe, ${item.streetName} 1`,
  })

const addButton = () => screen.getByRole('button', { name: `${NS}.addAddress` })

function renderList(addresses: AddressResponse[], defaultShipping?: string) {
  mockAddresses = addresses
  mockDefaultShippingAddressId = defaultShipping
  const view = render(<CustomerAddresses />)
  return { ...view, user: userEvent.setup() }
}

/** Confirms the removal by keyboard, then lets the list refetch without it. */
async function removeByKeyboard(
  user: ReturnType<typeof userEvent.setup>,
  rerender: (ui: React.ReactElement) => void,
  item: AddressResponse
) {
  act(() => deleteButton(item).focus())
  await user.keyboard('{Enter}')
  await screen.findByRole('alertdialog')
  await user.tab()
  await user.keyboard('{Enter}')
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  )
  mockAddresses = mockAddresses.filter(({ id }) => id !== item.id)
  if (mockDefaultShippingAddressId === item.id) {
    mockDefaultShippingAddressId = undefined
  }
  rerender(<CustomerAddresses />)
}

/** Opens an address's edit sheet by keyboard and changes its city; returns the sheet's Save button. */
async function openEditAndChangeCity(
  user: ReturnType<typeof userEvent.setup>,
  item: AddressResponse
) {
  act(() => editButton(item).focus())
  await user.keyboard('{Enter}')
  const sheet = await screen.findByRole('dialog')
  const city = within(sheet).getByRole('textbox', {
    name: /address\.form\.fields\.city/,
  })
  await user.clear(city)
  await user.type(city, 'Hamburg')
  return within(sheet).getByRole('button', { name: 'account.myAccount.save' })
}

// Lets the dialog's own close focus run, so a check sees where focus stays
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)))

describe('CustomerAddresses', () => {
  beforeEach(() => {
    mockHandleDeleteConfirm.mockReset()
    mockHandleDeleteConfirm.mockImplementation(
      async (_id: string, onSuccess?: () => void) => onSuccess?.()
    )
    mockHandleUpdateAddress.mockReset()
    mockIsUpdating = false
    mockIsDeleting = false
  })

  describe('focus after removing an address', () => {
    it('moves to the next address in the order shown, defaults first', async () => {
      // C is the default, so the list shows C, A, B
      const { user, rerender } = renderList([A, B, C], 'c')

      await removeByKeyboard(user, rerender, C)

      await waitFor(() => expect(deleteButton(A)).toHaveFocus())
      await settle()
      expect(deleteButton(A)).toHaveFocus()
    })

    it('moves to the one after, not the first left, when a middle address was removed', async () => {
      const { user, rerender } = renderList([A, B, C])

      await removeByKeyboard(user, rerender, B)

      await waitFor(() => expect(deleteButton(C)).toHaveFocus())
    })

    it('moves to the one before when the last address shown was removed', async () => {
      const { user, rerender } = renderList([A, B])

      await removeByKeyboard(user, rerender, B)

      await waitFor(() => expect(deleteButton(A)).toHaveFocus())
    })

    it('moves to the add button when no address is left', async () => {
      const { user, rerender } = renderList([A])

      await removeByKeyboard(user, rerender, A)

      await waitFor(() => expect(addButton()).toHaveFocus())
      await settle()
      expect(addButton()).toHaveFocus()
    })

    it('moves to the next address when the confirmation was closed before the delete succeeded', async () => {
      let succeed = () => {}
      mockHandleDeleteConfirm.mockImplementation(
        (_id: string, onSuccess?: () => void) =>
          new Promise<void>((resolve) => {
            succeed = () => {
              onSuccess?.()
              resolve()
            }
          })
      )
      const { user, rerender } = renderList([A, B])
      act(() => deleteButton(A).focus())
      await user.keyboard('{Enter}')
      await screen.findByRole('alertdialog')
      await user.tab()
      await user.keyboard('{Enter}')
      mockIsDeleting = true
      rerender(<CustomerAddresses />)
      await user.keyboard('{Escape}')
      await waitFor(() => expect(deleteButton(A)).toHaveFocus())

      await act(async () => succeed())
      mockIsDeleting = false
      mockAddresses = [B]
      rerender(<CustomerAddresses />)

      await waitFor(() => expect(deleteButton(B)).toHaveFocus())
      await settle()
      expect(deleteButton(B)).toHaveFocus()
    })

    it('leaves focus where the shopper moved it before the list updated', async () => {
      const { user, rerender } = renderList([A, B])
      act(() => deleteButton(A).focus())
      await user.keyboard('{Enter}')
      await screen.findByRole('alertdialog')
      await user.tab()
      await user.keyboard('{Enter}')
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      )
      await settle()

      act(() => editButton(B).focus())
      mockAddresses = [B]
      rerender(<CustomerAddresses />)

      await settle()
      expect(editButton(B)).toHaveFocus()
    })
  })

  describe('focus after the address sheet closes', () => {
    it('returns to the edit button that opened it on Escape', async () => {
      const { user } = renderList([A, B])
      act(() => editButton(B).focus())
      await user.keyboard('{Enter}')
      await screen.findByRole('dialog')

      await user.keyboard('{Escape}')

      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      )
      await waitFor(() => expect(editButton(B)).toHaveFocus())
    })

    it('returns to the add button after the close button', async () => {
      const { user } = renderList([A])
      act(() => addButton().focus())
      await user.keyboard('{Enter}')
      const sheet = await screen.findByRole('dialog')

      await user.click(
        within(sheet).getByRole('button', { name: 'common.close' })
      )

      await waitFor(() => expect(addButton()).toHaveFocus())
    })

    it('returns to the edit button after saving', async () => {
      mockHandleUpdateAddress.mockImplementation(
        async (_data: unknown, onSuccess?: () => void) => onSuccess?.()
      )
      const { user } = renderList([A, B])
      const save = await openEditAndChangeCity(user, A)

      await user.click(save)

      await waitFor(() => expect(mockHandleUpdateAddress).toHaveBeenCalled())
      await waitFor(() => expect(editButton(A)).toHaveFocus())
    })

    it('keeps focus on Save while an update is pending and after it fails, ignoring a second press', async () => {
      // Fails: resolves without calling onSuccess, so the sheet stays open
      mockHandleUpdateAddress.mockResolvedValue(undefined)
      const { user, rerender } = renderList([A])
      const save = await openEditAndChangeCity(user, A)
      act(() => save.focus())
      await user.keyboard('{Enter}')
      await waitFor(() => expect(mockHandleUpdateAddress).toHaveBeenCalled())

      mockIsUpdating = true
      rerender(<CustomerAddresses />)
      expect(save).toHaveAccessibleName('account.myAccount.saving')
      expect(save).toHaveAttribute('aria-disabled', 'true')
      expect(save).toBeEnabled()
      await user.keyboard('{Enter}')

      mockIsUpdating = false
      rerender(<CustomerAddresses />)
      expect(save).toHaveFocus()
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(mockHandleUpdateAddress).toHaveBeenCalledTimes(1)
    })

    it('sends nothing when the form is submitted from a field while an update is pending', async () => {
      mockHandleUpdateAddress.mockReturnValue(new Promise(() => {}))
      const { user, rerender } = renderList([A])
      const save = await openEditAndChangeCity(user, A)
      await user.click(save)
      await waitFor(() => expect(mockHandleUpdateAddress).toHaveBeenCalled())

      mockIsUpdating = true
      rerender(<CustomerAddresses />)
      // Enter in a field submits the form whatever the state of its button
      fireEvent.submit(document.getElementById('customer-address-form')!)
      await settle()

      expect(mockHandleUpdateAddress).toHaveBeenCalledTimes(1)
    })

    it('keeps Save focusable but inert on an unchanged edit form', async () => {
      const { user } = renderList([A])
      act(() => editButton(A).focus())
      await user.keyboard('{Enter}')
      const sheet = await screen.findByRole('dialog')
      const save = within(sheet).getByRole('button', {
        name: 'account.myAccount.save',
      })

      expect(save).toBeEnabled()
      expect(save).toHaveAttribute('aria-disabled', 'true')
      act(() => save.focus())
      await user.keyboard('{Enter}')
      fireEvent.submit(document.getElementById('customer-address-form')!)
      await settle()

      expect(mockHandleUpdateAddress).not.toHaveBeenCalled()
      expect(save).toHaveFocus()
    })

    it('returns to its opener even when a click did not focus it', async () => {
      const { user } = renderList([A, B])

      // Safari and Firefox on macOS do not focus a clicked button
      fireEvent.click(editButton(B))
      await screen.findByRole('dialog')
      await user.keyboard('{Escape}')

      await waitFor(() => expect(editButton(B)).toHaveFocus())
    })
  })
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AddressResponse } from '@core/contracts/customer/address'
import { CustomerAddressItem } from '../customer-address-item'

// Interpolates values so the address shows up in accessible names
jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, string>) => {
      const fullKey = ns ? `${ns}.${key}` : key
      return values ? `${fullKey} ${Object.values(values).join(' ')}` : fullKey
    },
}))

const mockHandleDeleteConfirm = jest.fn()
let mockIsDeleting = false

jest.mock('../customer-use-customer-address-operations', () => ({
  useCustomerAddressOperations: () => ({
    handleDeleteConfirm: mockHandleDeleteConfirm,
    isDeleteAddressPending: mockIsDeleting,
    handleSetDefaultShipping: jest.fn(),
    handleSetDefaultBilling: jest.fn(),
    isSetDefaultShippingPending: false,
    isSetDefaultBillingPending: false,
  }),
}))

const NS = 'account.myAccount.addresses'
const ADDRESS_NAME = 'Jane Doe, Hauptstraße 5'

const address: AddressResponse = {
  id: 'addr-1',
  firstName: 'Jane',
  lastName: 'Doe',
  streetName: 'Hauptstraße',
  streetNumber: '5',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
}

const deleteButton = () =>
  screen.getByRole('button', {
    name: `${NS}.deleteAriaLabel ${ADDRESS_NAME}`,
  })

const confirmation = () =>
  screen.getByRole('alertdialog', {
    name: `${NS}.deleteConfirmation ${ADDRESS_NAME}`,
  })

function renderItem() {
  const onEdit = jest.fn()
  const onRemoved = jest.fn()
  const item = () => (
    <CustomerAddressItem
      address={address}
      isDefaultShipping={false}
      isDefaultBilling={false}
      onEdit={onEdit}
      onRemoved={onRemoved}
    />
  )
  const { rerender } = render(item())
  return {
    onEdit,
    onRemoved,
    rerender: () => rerender(item()),
    user: userEvent.setup(),
  }
}

async function openConfirmation(user: ReturnType<typeof userEvent.setup>) {
  act(() => deleteButton().focus())
  await user.keyboard('{Enter}')
  return confirmation()
}

describe('CustomerAddressItem', () => {
  beforeEach(() => {
    mockHandleDeleteConfirm.mockReset()
    mockIsDeleting = false
  })

  it('is a group labelled by the address', () => {
    renderItem()

    expect(
      screen.getByRole('group', { name: /Jane Doe.*Hauptstraße 5/ })
    ).toBeInTheDocument()
  })

  it('names edit and delete after the address', () => {
    renderItem()

    expect(
      screen.getByRole('button', {
        name: `${NS}.editAriaLabel ${ADDRESS_NAME}`,
      })
    ).toBeInTheDocument()
    expect(deleteButton()).toBeInTheDocument()
  })

  it('hands the edit button to onEdit as the opener', async () => {
    const { onEdit, user } = renderItem()
    const edit = screen.getByRole('button', {
      name: `${NS}.editAriaLabel ${ADDRESS_NAME}`,
    })

    await user.click(edit)

    expect(onEdit).toHaveBeenCalledWith(address, edit)
  })

  describe('removal confirmation', () => {
    it('is a modal alert dialog named after the address, with focus on cancel', async () => {
      const { user } = renderItem()

      const dialog = await openConfirmation(user)

      expect(dialog).toHaveAccessibleDescription(
        'account.myAccount.addresses.deleteConfirmationDescription'
      )
      expect(
        screen.getByRole('button', { name: 'account.myAccount.cancel' })
      ).toHaveFocus()
      // The page behind it is hidden from assistive technology
      expect(screen.queryByRole('group')).not.toBeInTheDocument()
    })

    it('keeps Tab and Shift+Tab between its two buttons', async () => {
      const { user } = renderItem()
      await openConfirmation(user)
      const cancel = screen.getByRole('button', {
        name: 'account.myAccount.cancel',
      })
      const confirm = screen.getByRole('button', { name: `${NS}.delete` })

      await user.tab()
      expect(confirm).toHaveFocus()
      await user.tab()
      expect(cancel).toHaveFocus()
      await user.tab({ shift: true })
      expect(confirm).toHaveFocus()
    })

    it('closes on Escape and returns focus to the delete button', async () => {
      const { user, onRemoved } = renderItem()
      await openConfirmation(user)

      await user.keyboard('{Escape}')

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      )
      await waitFor(() => expect(deleteButton()).toHaveFocus())
      expect(mockHandleDeleteConfirm).not.toHaveBeenCalled()
      expect(onRemoved).not.toHaveBeenCalled()
    })

    it('returns focus to the delete button after cancel', async () => {
      const { user } = renderItem()
      await openConfirmation(user)

      await user.keyboard('{Enter}')

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      )
      await waitFor(() => expect(deleteButton()).toHaveFocus())
    })

    it('returns focus to the delete button even when a click did not focus it', async () => {
      const { user } = renderItem()

      // Safari and Firefox on macOS do not focus a clicked button
      fireEvent.click(deleteButton())
      await user.click(
        screen.getByRole('button', { name: 'account.myAccount.cancel' })
      )

      await waitFor(() => expect(deleteButton()).toHaveFocus())
    })

    it('reports the removal and leaves focus to the list instead of the removed card', async () => {
      mockHandleDeleteConfirm.mockImplementation(
        async (_id: string, onSuccess?: () => void) => onSuccess?.()
      )
      const { user, onRemoved } = renderItem()
      await openConfirmation(user)

      await user.click(screen.getByRole('button', { name: `${NS}.delete` }))

      expect(mockHandleDeleteConfirm).toHaveBeenCalledWith(
        'addr-1',
        expect.any(Function)
      )
      expect(onRemoved).toHaveBeenCalledWith('addr-1')
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      )
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
      expect(deleteButton()).not.toHaveFocus()
    })

    it('keeps focus on Delete and sends one delete however often it is pressed', async () => {
      // Never settles, so the delete stays pending
      mockHandleDeleteConfirm.mockReturnValue(new Promise(() => {}))
      const { user, rerender } = renderItem()
      await openConfirmation(user)
      await user.tab()
      await user.keyboard('{Enter}')
      const confirm = screen.getByRole('button', { name: `${NS}.delete` })

      mockIsDeleting = true
      rerender()
      await user.keyboard('{Enter}')

      expect(mockHandleDeleteConfirm).toHaveBeenCalledTimes(1)
      expect(confirm).toHaveAccessibleName(`${NS}.deleting`)
      expect(confirm).toHaveAttribute('aria-disabled', 'true')
      expect(confirm).toBeEnabled()
      expect(confirm).toHaveFocus()
    })

    it.each([
      ['Escape', '{Escape}'],
      ['Cancel', '{Shift>}{Tab}{/Shift}{Enter}'],
    ])(
      'closes on %s while deleting and returns focus to the delete button, which ignores presses until the delete settles',
      async (_closer, keys) => {
        mockHandleDeleteConfirm.mockReturnValue(new Promise(() => {}))
        const { user, rerender } = renderItem()
        await openConfirmation(user)
        await user.tab()
        await user.keyboard('{Enter}')
        mockIsDeleting = true
        rerender()

        await user.keyboard(keys)

        await waitFor(() =>
          expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
        )
        await waitFor(() => expect(deleteButton()).toHaveFocus())
        expect(deleteButton()).toHaveAttribute('aria-disabled', 'true')
        await user.keyboard('{Enter}')
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      }
    )

    it('leaves focus on the delete button when a delete closed early then fails', async () => {
      let settle = () => {}
      // Fails: settles without calling onSuccess
      mockHandleDeleteConfirm.mockReturnValue(
        new Promise<void>((resolve) => (settle = resolve))
      )
      const { user, rerender, onRemoved } = renderItem()
      await openConfirmation(user)
      await user.tab()
      await user.keyboard('{Enter}')
      mockIsDeleting = true
      rerender()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(deleteButton()).toHaveFocus())

      await act(async () => settle())
      mockIsDeleting = false
      rerender()
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

      expect(onRemoved).not.toHaveBeenCalled()
      expect(deleteButton()).toHaveFocus()
      expect(deleteButton()).not.toHaveAttribute('aria-disabled')
    })

    it('stays open with focus inside when the removal fails', async () => {
      mockHandleDeleteConfirm.mockResolvedValue(undefined)
      const { user, onRemoved } = renderItem()
      await openConfirmation(user)
      const confirm = screen.getByRole('button', { name: `${NS}.delete` })

      await user.click(confirm)

      expect(onRemoved).not.toHaveBeenCalled()
      expect(confirmation()).toBeInTheDocument()
      expect(confirm).toHaveFocus()
    })
  })
})

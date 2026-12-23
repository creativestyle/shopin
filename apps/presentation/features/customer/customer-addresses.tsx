'use client'

import { useTranslations } from 'next-intl'
import { FC, useEffect, useRef, useState, type MouseEvent } from 'react'
import { useCustomerAddresses } from './customer-use-customer-addresses'
import {
  sortAddresses,
  cleanAddressData,
  getAddressFormDefaultValues,
} from '@/features/address/address-utils'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetBody,
  SheetFooter,
} from '@/components/ui/sheet'
import { AddressForm } from '@/features/address/address-form'
import { CustomerAddressItem } from './customer-address-item'
import { CustomerAddressDefaultActions } from './customer-address-default-actions'
import {
  AddressResponse,
  UpdateAddressRequest,
} from '@core/contracts/customer/address'
import { useCustomerAddressOperations } from './customer-use-customer-address-operations'
import { useCustomer } from './customer-use-customer'
import { AddressBase } from '@core/contracts/address/address-base'
import PlusIcon from '@/public/icons/plus.svg'
import { ErrorDisplay } from '@/components/ui/error-display'
import { CustomerAddressesSkeleton } from './customer-addresses-skeleton'
import { focusFellToPage } from '@/lib/focus'

/** The address shown after the removed one, else the one before it, among those still listed. */
function addressAfterRemoval(
  shownOrder: string[],
  removedId: string,
  remainingIds: string[]
) {
  const index = shownOrder.indexOf(removedId)
  const isRemaining = (id: string) => remainingIds.includes(id)
  return (
    shownOrder.slice(index + 1).find(isRemaining) ??
    shownOrder.slice(0, index).reverse().find(isRemaining)
  )
}

export const CustomerAddresses: FC = () => {
  const t = useTranslations('account.myAccount')
  const {
    addresses,
    defaultShippingAddressId,
    defaultBillingAddressId,
    isLoading,
    error,
  } = useCustomerAddresses()
  const {
    handleAddAddress,
    handleUpdateAddress,
    isAddAddressPending,
    isUpdateAddressPending,
  } = useCustomerAddressOperations()
  const { customer } = useCustomer()
  const [open, setOpen] = useState(false)
  const [editingAddress, setEditingAddress] = useState<
    AddressResponse | undefined
  >(undefined)
  const [formState, setFormState] = useState({ isDirty: false })
  const sheetOpenerRef = useRef<HTMLElement | null>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const deleteButtons = useRef(new Map<string, HTMLButtonElement>())
  const removal = useRef<{ id: string; shownOrder: string[] } | null>(null)

  const sortedAddresses = sortAddresses(
    addresses,
    defaultShippingAddressId,
    defaultBillingAddressId
  )
  const shownOrder = sortedAddresses.flatMap(({ id }) => (id ? [id] : []))

  // Waits for the removed card to leave the list, so focus lands on what stays
  useEffect(() => {
    const pending = removal.current
    if (!pending || shownOrder.includes(pending.id)) {
      return
    }
    removal.current = null
    if (!focusFellToPage()) {
      return
    }
    const nextId = addressAfterRemoval(
      pending.shownOrder,
      pending.id,
      shownOrder
    )
    const target = nextId
      ? deleteButtons.current.get(nextId)
      : addButtonRef.current
    target?.focus()
  }, [shownOrder])

  const handleCreate = (event: MouseEvent<HTMLButtonElement>) => {
    sheetOpenerRef.current = event.currentTarget
    setEditingAddress(undefined)
    setOpen(true)
  }

  const handleEdit = (address: AddressResponse, opener: HTMLElement) => {
    sheetOpenerRef.current = opener
    setEditingAddress(address)
    setOpen(true)
  }

  const handleRemoved = (addressId: string) => {
    removal.current = { id: addressId, shownOrder }
  }

  const registerDeleteButton =
    (addressId?: string) => (button: HTMLButtonElement | null) => {
      if (!button || !addressId) {
        return
      }
      deleteButtons.current.set(addressId, button)
      return () => {
        deleteButtons.current.delete(addressId)
      }
    }

  const handleSuccess = () => {
    setOpen(false)
    setEditingAddress(undefined)
  }

  const isSaving = isAddAddressPending || isUpdateAddressPending
  const isUnchangedEdit = !!editingAddress && !formState.isDirty

  const handleFormSubmit = async (data: AddressBase) => {
    if (isSaving || isUnchangedEdit) {
      return
    }
    const isEditing = !!editingAddress
    const addressData = {
      ...data,
      ...(editingAddress && { id: editingAddress.id }),
    }
    const cleanedData = cleanAddressData(addressData, isEditing)
    if (isEditing) {
      await handleUpdateAddress(
        cleanedData as UpdateAddressRequest,
        handleSuccess
      )
    } else {
      await handleAddAddress(cleanedData, handleSuccess)
    }
  }

  if (isLoading) {
    return <CustomerAddressesSkeleton />
  }

  if (error) {
    return <ErrorDisplay>{t('addresses.loadError')}</ErrorDisplay>
  }

  return (
    <>
      <div className='grid grid-cols-1 gap-4 xl:grid-cols-2'>
        {sortedAddresses.length === 0 && (
          <p className='text-gray-600'>{t('addresses.noAddresses')}</p>
        )}
        {sortedAddresses.length > 0 &&
          sortedAddresses.map((address) => (
            <CustomerAddressItem
              key={address.id}
              address={address}
              isDefaultShipping={address.id === defaultShippingAddressId}
              isDefaultBilling={address.id === defaultBillingAddressId}
              onEdit={handleEdit}
              onRemoved={handleRemoved}
              deleteButtonRef={registerDeleteButton(address.id)}
            />
          ))}
      </div>
      <div className='mt-8'>
        <Button
          ref={addButtonRef}
          variant='secondary'
          className='w-full xl:w-auto'
          onClick={handleCreate}
          aria-label={t('addresses.addAddress')}
          disabled={isLoading}
        >
          <PlusIcon className='size-5' />
          {t('addresses.addAddress')}
        </Button>
        <Sheet
          open={open}
          onOpenChange={(isOpen) => {
            setOpen(isOpen)
            if (!isOpen) {
              setEditingAddress(undefined)
            }
          }}
        >
          <SheetContent
            className='w-full max-w-xl'
            restoreFocusRef={sheetOpenerRef}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            aria-describedby={undefined}
          >
            <SheetHeader>
              <SheetTitle>
                {editingAddress
                  ? t('addresses.edit')
                  : t('addresses.addAddress')}
              </SheetTitle>
            </SheetHeader>
            <SheetBody>
              <AddressForm
                key={editingAddress?.id || 'new-address'}
                formId='customer-address-form'
                showDefaultAddressOptions={!editingAddress}
                defaultValues={getAddressFormDefaultValues(
                  editingAddress,
                  customer
                )}
                onStateChange={setFormState}
                onSubmit={handleFormSubmit}
              />
              {editingAddress && (
                <CustomerAddressDefaultActions
                  addressId={editingAddress.id}
                  isDefaultShipping={
                    editingAddress.id === defaultShippingAddressId
                  }
                  isDefaultBilling={
                    editingAddress.id === defaultBillingAddressId
                  }
                  className='mt-6 border-t border-gray-200 pt-4'
                />
              )}
            </SheetBody>
            <SheetFooter>
              {/* aria-disabled keeps it focusable and announced; the submit handler ignores presses */}
              <Button
                type='submit'
                form='customer-address-form'
                className='w-full'
                aria-disabled={isSaving || isUnchangedEdit || undefined}
              >
                {isSaving ? t('saving') : t('save')}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </div>
    </>
  )
}

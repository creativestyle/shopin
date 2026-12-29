'use client'

import { Button } from '@/components/ui/button'
import { useCustomerAddressOperations } from './customer-use-customer-address-operations'
import { AddressResponse } from '@core/contracts/customer/address'
import { useTranslations } from 'next-intl'
import { FC, useId, useRef, useState, type MouseEvent, type Ref } from 'react'
import PencilIcon from '@/public/icons/pencil.svg'
import TrashIcon from '@/public/icons/trash-bin.svg'
import { cn } from '@/lib/utils'
import { CustomerAddressRemovalConfirmation } from './components/customer-address-removal-confirmation'
import { CustomerAddressDefaultActions } from './customer-address-default-actions'
import { useFormatAddressLines } from '@/features/address/use-format-address-lines'
import { Card } from '@/components/ui/card'

interface CustomerAddressItemProps {
  address: AddressResponse
  isDefaultShipping: boolean
  isDefaultBilling: boolean
  /** `opener` is the edit button, so the edit sheet can hand focus back to it. */
  onEdit: (address: AddressResponse, opener: HTMLElement) => void
  /** Called once the address is removed, before its card leaves the list. */
  onRemoved?: (addressId: string) => void
  deleteButtonRef?: Ref<HTMLButtonElement>
}

export const CustomerAddressItem: FC<CustomerAddressItemProps> = ({
  address,
  isDefaultShipping,
  isDefaultBilling,
  onEdit,
  onRemoved,
  deleteButtonRef,
}) => {
  const t = useTranslations('account.myAccount')
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const addressLabelId = useId()
  const deleteOpenerRef = useRef<HTMLElement | null>(null)
  const removedRef = useRef(false)
  const { handleDeleteConfirm, isDeleteAddressPending } =
    useCustomerAddressOperations()

  const handleDeleteClick = (event: MouseEvent<HTMLButtonElement>) => {
    deleteOpenerRef.current = event.currentTarget
    removedRef.current = false
    setShowDeleteConfirmation(true)
  }

  const onDeleteConfirm = async () => {
    const addressId = address.id
    if (!addressId) {
      return
    }
    await handleDeleteConfirm(addressId, () => {
      removedRef.current = true
      onRemoved?.(addressId)
      setShowDeleteConfirmation(false)
    })
  }

  const handleDeleteCancel = () => setShowDeleteConfirmation(false)

  const addressLines = useFormatAddressLines(address)
  // Name + street tells apart several addresses of the same person
  const addressName = addressLines.slice(0, 2).join(', ')

  return (
    <Card
      role='group'
      aria-labelledby={addressLabelId}
      scheme={isDefaultShipping || isDefaultBilling ? 'gray' : 'white'}
      className={cn('flex flex-col justify-between border', {
        'border-transparent': isDefaultShipping || isDefaultBilling,
        'border-gray-200': !isDefaultShipping && !isDefaultBilling,
      })}
    >
      <CustomerAddressRemovalConfirmation
        open={showDeleteConfirmation}
        addressName={addressName}
        onConfirm={onDeleteConfirm}
        onCancel={handleDeleteCancel}
        isDeleting={isDeleteAddressPending}
        restoreFocusRef={deleteOpenerRef}
        onCloseAutoFocus={(event) => {
          // Its card is leaving: the list moves focus on, not back to this delete button
          if (removedRef.current) {
            event.preventDefault()
          }
        }}
      />

      <div className='mb-4 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:justify-between sm:gap-2'>
        <div
          id={addressLabelId}
          className='space-y-1 text-sm text-gray-900'
        >
          {addressLines.map((line, index) => (
            <div
              key={index}
              className={cn({ 'text-lg font-bold': index === 0 })}
            >
              {line}
            </div>
          ))}
        </div>
        <div className='flex flex-col gap-y-2 sm:items-end sm:gap-y-1'>
          <Button
            variant='primary'
            scheme='black'
            size='sm'
            onClick={(event) => onEdit(address, event.currentTarget)}
            aria-label={t('addresses.editAriaLabel', { address: addressName })}
          >
            <PencilIcon className='size-4' />
            {t('addresses.edit')}
          </Button>
          <Button
            ref={deleteButtonRef}
            variant='secondary'
            scheme='black'
            size='sm'
            // aria-disabled keeps it focusable, so focus can come back here while its delete runs
            onClick={isDeleteAddressPending ? undefined : handleDeleteClick}
            aria-disabled={isDeleteAddressPending || undefined}
            aria-label={t('addresses.deleteAriaLabel', {
              address: addressName,
            })}
          >
            <TrashIcon className='size-4' />
            {t('addresses.delete')}
          </Button>
        </div>
      </div>

      <CustomerAddressDefaultActions
        addressId={address.id}
        isDefaultShipping={isDefaultShipping}
        isDefaultBilling={isDefaultBilling}
        className='border-t border-gray-200 pt-4'
      />
    </Card>
  )
}

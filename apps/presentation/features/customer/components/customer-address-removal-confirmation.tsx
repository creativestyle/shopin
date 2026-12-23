'use client'

import { useRef, FC, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface CustomerAddressRemovalConfirmationProps {
  open: boolean
  /** The name the address's own buttons go by, so the question names the same address. */
  addressName: string
  onConfirm: () => void
  onCancel: () => void
  isDeleting: boolean
  /** The delete button that opened the confirmation: focus goes back there on cancel. */
  restoreFocusRef: RefObject<HTMLElement | null>
  onCloseAutoFocus?: (event: Event) => void
}

export const CustomerAddressRemovalConfirmation: FC<
  CustomerAddressRemovalConfirmationProps
> = ({
  open,
  addressName,
  onConfirm,
  onCancel,
  isDeleting,
  restoreFocusRef,
  onCloseAutoFocus,
}) => {
  const t = useTranslations('account.myAccount')
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onCancel()
        }
      }}
    >
      <DialogContent
        role='alertdialog'
        showCloseButton={false}
        restoreFocusRef={restoreFocusRef}
        className='md:max-w-120'
        // The removal cannot be undone, so the least destructive choice takes focus
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          cancelButtonRef.current?.focus({ preventScroll: true })
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>
            {t('addresses.deleteConfirmation', { addressLabel: addressName })}
          </DialogTitle>
        </DialogHeader>
        <DialogBody tabIndex={-1}>
          <DialogDescription className='mb-0'>
            {t('addresses.deleteConfirmationDescription')}
          </DialogDescription>
        </DialogBody>
        <DialogFooter className='flex flex-col gap-2 sm:flex-row sm:justify-end'>
          {/* Closes while a delete runs too, so a stalled request never traps the shopper */}
          <Button
            ref={cancelButtonRef}
            variant='secondary'
            scheme='black'
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
          {/* aria-disabled, not disabled: disabling the focused button would drop focus out of the dialog */}
          <Button
            aria-disabled={isDeleting || undefined}
            onClick={isDeleting ? undefined : onConfirm}
          >
            {isDeleting ? t('addresses.deleting') : t('addresses.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

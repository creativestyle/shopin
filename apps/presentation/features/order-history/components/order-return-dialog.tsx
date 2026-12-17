'use client'

import { type FC, type FormEvent, type RefObject, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import {
  RETURN_REASONS,
  type ReturnErrorCode,
  type ReturnOptionsResponse,
  type ReturnReason,
} from '@core/contracts/order/return'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select } from '@/components/ui/select'
import { QuantitySwitcher } from '@/components/ui/quantity-switcher/quantity-switcher'
import { ErrorDisplay } from '@/components/ui/error-display'
import { useCreateReturn } from '../hooks/use-create-return'
import { ReturnRefusedError } from '../lib/return-refused-error'
import { ReturnTerms } from './return-terms'

type OrderLine = OrderResponse['lineItems'][number]

interface OrderReturnDialogProps {
  order: OrderResponse
  returnOptions: ReturnOptionsResponse
  locale: string
  /** Without it the trigger is gone; an open dialog stays, so a refusal keeps its message */
  canReturn: boolean
  /** Takes focus on close when the trigger is gone */
  closeFocusRef: RefObject<HTMLElement | null>
}

// A calendar day (YYYY-MM-DD) as that day in any zone
const formatDay = (day: string, locale: string) =>
  new Date(`${day}T00:00:00.000Z`).toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** The customer picks items, quantities and a reason, sees the window and cost, and requests the return. */
export const OrderReturnDialog: FC<OrderReturnDialogProps> = ({
  order,
  returnOptions,
  locale,
  canReturn,
  closeFocusRef,
}) => {
  const t = useTranslations('orderHistory.returns')
  const baseId = useId()
  const formId = `${baseId}-form`
  const [open, setOpen] = useState(false)
  // Line id -> quantity to return, for the lines picked
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [reason, setReason] = useState<ReturnReason | undefined>()
  const [refusal, setRefusal] = useState<ReturnErrorCode | undefined>()
  const { createReturn, isPending } = useCreateReturn(order.id)

  const lines = new Map<string, OrderLine>(
    order.lineItems.map((line) => [line.id, line])
  )
  // What can still go back of each line; a reload after a refusal may lower it
  const returnable = new Map(
    returnOptions.lines.map((l) => [l.lineItemId, l.returnableQuantity])
  )
  const pickedQuantity = (lineItemId: string) => {
    const max = returnable.get(lineItemId) ?? 0
    const quantity = picked[lineItemId]
    return quantity === undefined || max === 0
      ? undefined
      : Math.min(quantity, max)
  }
  const items = Object.keys(picked).flatMap((lineItemId) => {
    const quantity = pickedQuantity(lineItemId)
    return quantity === undefined ? [] : [{ lineItemId, quantity }]
  })

  const reset = () => {
    setPicked({})
    setReason(undefined)
    setRefusal(undefined)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!items.length || !reason) {
      return
    }
    setRefusal(undefined)
    const result = await createReturn({ items, reason })
    if (result.success) {
      setOpen(false)
      reset()
    } else if (result.error instanceof ReturnRefusedError) {
      setRefusal(result.error.code)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          reset()
        }
      }}
    >
      {canReturn && (
        <DialogTrigger asChild>
          <Button
            variant='secondary'
            scheme='black'
          >
            {t('start')}
          </Button>
        </DialogTrigger>
      )}
      {/* Header, body and footer stay the dialog's own children: its layout scrolls the body between them */}
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (!canReturn && closeFocusRef.current) {
            event.preventDefault()
            closeFocusRef.current.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('dialogTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <DialogDescription>{t('dialogDescription')}</DialogDescription>
          <ReturnTerms
            returnOptions={returnOptions}
            locale={locale}
            className='mb-4'
          />
          <form
            id={formId}
            onSubmit={handleSubmit}
          >
            <ul
              role='list'
              className='mb-6 flex flex-col gap-4'
            >
              {returnOptions.lines.map((option) => {
                const line = lines.get(option.lineItemId)
                if (!line) {
                  return null
                }
                const id = `${baseId}-${line.id}`
                const quantity = pickedQuantity(line.id)
                const returnable = option.returnableQuantity > 0
                const setQuantity = (value: number) =>
                  setPicked((prev) => ({ ...prev, [line.id]: value }))
                return (
                  <li
                    key={line.id}
                    className='flex flex-wrap items-center justify-between gap-3'
                  >
                    <div className='flex items-start gap-3'>
                      <Checkbox
                        id={id}
                        checked={quantity !== undefined}
                        disabled={!returnable}
                        aria-label={t('selectItem', { name: line.name })}
                        ariaDescribedBy={`${id}-status`}
                        onCheckedChange={(checked) =>
                          setPicked((prev) => {
                            const next = { ...prev }
                            if (checked === true) {
                              next[line.id] = 1
                            } else {
                              delete next[line.id]
                            }
                            return next
                          })
                        }
                      />
                      <label
                        htmlFor={id}
                        className='flex flex-col text-sm'
                      >
                        <span className='font-bold text-gray-950'>
                          {line.name}
                        </span>
                        <span
                          id={`${id}-status`}
                          className='text-gray-500'
                        >
                          {returnable
                            ? t('returnUntil', {
                                date: formatDay(option.returnUntil, locale),
                              })
                            : option.windowOpen
                              ? t('allReturned')
                              : t('windowClosed')}
                        </span>
                      </label>
                    </div>
                    {quantity !== undefined && (
                      <QuantitySwitcher
                        value={quantity}
                        min={1}
                        max={option.returnableQuantity}
                        onDecrease={() =>
                          setQuantity(Math.max(1, quantity - 1))
                        }
                        onIncrease={() =>
                          setQuantity(
                            Math.min(option.returnableQuantity, quantity + 1)
                          )
                        }
                        onChange={setQuantity}
                        ariaLabel={t('quantity', { name: line.name })}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
            <Select
              label={t('reason')}
              required
              value={reason}
              onValueChange={(value) => setReason(value as ReturnReason)}
              options={RETURN_REASONS.map((value) => ({
                value,
                label: t(`reasons.${value}`),
              }))}
            />
            {refusal && (
              <ErrorDisplay className='mt-4'>
                {t(`errors.${refusal}`)}
              </ErrorDisplay>
            )}
          </form>
        </DialogBody>
        <DialogFooter className='flex flex-col gap-2 sm:flex-row sm:justify-end'>
          <DialogClose asChild>
            <Button
              type='button'
              variant='secondary'
              scheme='black'
            >
              {t('cancel')}
            </Button>
          </DialogClose>
          <Button
            type='submit'
            form={formId}
            variant='primary'
            scheme='black'
            disabled={!items.length || !reason || isPending}
          >
            {t('submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

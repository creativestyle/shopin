'use client'

import { FC, FormEvent, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  ORDER_NUMBER_FILTER_MAX_LENGTH,
  OrderStateSchema,
  type OrderState,
} from '@core/contracts/order/order'
import { TextInput } from '@/components/ui/inputs/text-input'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

// Radix Select items need a non-empty value
const ALL_STATUSES = 'all'

/** Takes focus when Clear unmounts; after a clear the list keeps it on screen unless the account has no orders. */
export const ORDER_NUMBER_INPUT_ID = 'order-history-order-number'

interface OrderHistoryFiltersProps {
  orderNumber?: string
  status?: OrderState
  withReturns?: boolean
  hasFilters: boolean
  onOrderNumberChange: (orderNumber: string | undefined) => void
  onStatusChange: (status: OrderState | undefined) => void
  /** Without it (returns off) there is no returns filter */
  onWithReturnsChange?: (withReturns: boolean) => void
  onClear: () => void
}

export const OrderHistoryFilters: FC<OrderHistoryFiltersProps> = ({
  orderNumber,
  status,
  withReturns = false,
  hasFilters,
  onOrderNumberChange,
  onStatusChange,
  onWithReturnsChange,
  onClear,
}) => {
  const t = useTranslations('orderHistory.filters')
  const withReturnsId = useId()
  const tState = useTranslations('orderHistory.orderState')

  // What the shopper types; follows the URL's value when that changes (a search, clearing)
  const [draft, setDraft] = useState(orderNumber ?? '')
  const [appliedNumber, setAppliedNumber] = useState(orderNumber)
  if (orderNumber !== appliedNumber) {
    setAppliedNumber(orderNumber)
    setDraft(orderNumber ?? '')
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onOrderNumberChange(draft)
  }

  return (
    <form
      role='search'
      aria-label={t('label')}
      onSubmit={handleSubmit}
      className='flex flex-col gap-3 lg:flex-row lg:items-center'
    >
      <div className='lg:flex-1'>
        <TextInput
          id={ORDER_NUMBER_INPUT_ID}
          name='orderNumber'
          label={t('orderNumber')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={ORDER_NUMBER_FILTER_MAX_LENGTH}
          autoComplete='off'
        />
      </div>
      <Button
        type='submit'
        variant='secondary'
        scheme='black'
      >
        {t('search')}
      </Button>
      <Select
        label={t('status')}
        value={status ?? ALL_STATUSES}
        options={[
          { value: ALL_STATUSES, label: t('allStatuses') },
          ...OrderStateSchema.options.map((state) => ({
            value: state,
            label: tState(state),
          })),
        ]}
        onValueChange={(value) =>
          onStatusChange(OrderStateSchema.safeParse(value).data)
        }
      />
      {onWithReturnsChange && (
        <div className='flex items-center gap-2'>
          <Checkbox
            id={withReturnsId}
            checked={withReturns}
            onCheckedChange={(checked) => onWithReturnsChange(checked === true)}
          />
          <label
            htmlFor={withReturnsId}
            className='text-sm'
          >
            {t('withReturns')}
          </label>
        </div>
      )}
      {hasFilters && (
        <Button
          type='button'
          variant='tertiary'
          scheme='black'
          onClick={onClear}
        >
          {t('clear')}
        </Button>
      )}
    </form>
  )
}

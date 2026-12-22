'use client'

import { RadioGroupItem } from '@/components/ui/radio-button'
import { cn } from '@/lib/utils'
import type { ShippingMethodResponse } from '@core/contracts/cart/shipping-method'
import { DeliveryMethodLabel } from './delivery-method-label'

interface DeliveryMethodItemProps {
  method: ShippingMethodResponse
  selectedMethod: string
  // Unique per group, so a method offered to two addresses keeps distinct ids
  idPrefix: string
}

export function DeliveryMethodItem({
  method,
  selectedMethod,
  idPrefix,
}: DeliveryMethodItemProps) {
  const description = method.description || method.name
  const id = `${idPrefix}-shipping-method-${method.id}`

  return (
    <div
      className={cn(
        'flex flex-col gap-6 rounded px-4 py-6',
        selectedMethod === method.id
          ? 'border border-gray-950'
          : 'border border-gray-100'
      )}
    >
      <div className='flex items-center justify-between gap-3'>
        <label className='flex flex-1 cursor-pointer items-center gap-3'>
          <RadioGroupItem
            value={method.id}
            id={id}
            aria-labelledby={`${id}-label`}
            className='shrink-0'
          />
          <span
            id={`${id}-label`}
            className='flex flex-1'
          >
            <DeliveryMethodLabel
              name={description}
              deliveryTime={method.deliveryTime}
              priceInCents={method.price.regularPriceInCents}
              currency={method.price.currency}
              fractionDigits={method.price.fractionDigits}
              freeAboveInCents={method.freeAbove?.regularPriceInCents}
              freeAboveCurrency={method.freeAbove?.currency}
              freeAboveFractionDigits={method.freeAbove?.fractionDigits}
            />
          </span>
        </label>
      </div>
    </div>
  )
}

'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { RadioGroup } from '@/components/ui/radio-button'
import type { ShippingMethodResponse } from '@core/contracts/cart/shipping-method'
import { DeliveryMethodItem } from './delivery-method-item'

interface DeliveryMethodOptionsProps {
  shippingMethods: ShippingMethodResponse[]
  selectedMethod: string
  onValueChange: (value: string) => void
  // The group's name; the step's title by default
  ariaLabel?: string
}

export function DeliveryMethodOptions({
  shippingMethods,
  selectedMethod,
  onValueChange,
  ariaLabel,
}: DeliveryMethodOptionsProps) {
  const t = useTranslations('checkout.deliveryMethod')
  const idPrefix = useId()

  return (
    <div className='flex flex-col gap-6'>
      <RadioGroup
        value={selectedMethod}
        onValueChange={onValueChange}
        aria-label={ariaLabel ?? t('title')}
        className='flex flex-col gap-2'
      >
        {shippingMethods.map((method) => (
          <DeliveryMethodItem
            key={method.id}
            method={method}
            selectedMethod={selectedMethod}
            idPrefix={idPrefix}
          />
        ))}
      </RadioGroup>
    </div>
  )
}

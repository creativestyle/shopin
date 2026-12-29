'use client'

import { useTranslations } from 'next-intl'
import { RadioGroup } from '@/components/ui/radio-button'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'
import { PaymentMethodItem } from './payment-method-item'

interface PaymentMethodOptionsProps {
  paymentMethods: PaymentMethodResponse[]
  selectedMethod: string
  onValueChange: (value: string) => void
}

export function PaymentMethodOptions({
  paymentMethods,
  selectedMethod,
  onValueChange,
}: PaymentMethodOptionsProps) {
  const t = useTranslations('checkout.payment')

  return (
    <div className='flex flex-col gap-6'>
      <RadioGroup
        value={selectedMethod}
        onValueChange={onValueChange}
        aria-label={t('title')}
        className='flex flex-col gap-2'
      >
        {paymentMethods.map((method) => (
          <PaymentMethodItem
            key={method.id}
            method={method}
            selectedMethod={selectedMethod}
          />
        ))}
      </RadioGroup>
    </div>
  )
}

'use client'

import { useLocale } from 'next-intl'
import { RadioGroupItem } from '@/components/ui/radio-button'
import { cn } from '@/lib/utils'
import type { PaymentMethodResponse } from '@core/contracts/cart/payment-method'

interface PaymentMethodItemProps {
  method: PaymentMethodResponse
  selectedMethod: string
}

export function PaymentMethodItem({
  method,
  selectedMethod,
}: PaymentMethodItemProps) {
  const locale = useLocale()

  const description = method.localizedDescription?.[locale] || method.name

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
            id={`payment-method-${method.id}`}
            aria-labelledby={`payment-method-${method.id}-label`}
            className='shrink-0'
          />
          <span
            id={`payment-method-${method.id}-label`}
            className='flex flex-1 flex-col gap-1'
          >
            <span className='text-sm/[1.6] text-gray-700'>{description}</span>
          </span>
          {method.logo && (
            // The provider's logo, from any host or a data: URL; the name beside it says what it is
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={method.logo}
              alt=''
              width={32}
              height={32}
              className='size-8 shrink-0 object-contain'
            />
          )}
        </label>
      </div>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type { SplitShippingResponse } from '@core/contracts/cart/cart'
import type { ShippingMethodResponse } from '@core/contracts/cart/shipping-method'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { useCart } from '@/features/cart/cart-use-cart'
import { useFormatAddressLines } from '@/features/address/use-format-address-lines'
import { useCheckoutService } from '../../hooks/use-checkout-service'
import { useShippingSplit } from '../../hooks/use-shipping-split'
import { shippingMethodsKeys } from '../../checkout-keys'
import { useCheckoutNavigation } from '../checkout-steps-frame/use-checkout-navigation'
import { useCheckoutButtonLabel } from '../checkout-steps-frame/use-checkout-button-label'
import { getNextStep } from '../checkout-steps-frame/checkout-steps-config'
import { DeliveryMethodOptions } from './delivery-method-options'

/** The method an address starts with: its own, else the default, else the first. */
function initialMethod(
  entry: SplitShippingResponse,
  methods: readonly ShippingMethodResponse[]
): string | undefined {
  const own = entry.shippingInfo?.shippingMethodId
  return (
    (own && methods.some((m) => m.id === own) ? own : undefined) ??
    (methods.find((m) => m.isDefault) ?? methods[0])?.id
  )
}

function SplitAddress({ entry }: { entry: SplitShippingResponse }) {
  const lines = useFormatAddressLines(entry.address)
  return <p className='text-sm text-gray-700'>{lines.join(', ')}</p>
}

/** A delivery method for each address of a split cart. */
export function DeliveryMethodSplit() {
  const t = useTranslations('checkout.deliveryMethod')
  const { cart } = useCart()
  const { checkoutService } = useCheckoutService()
  const { handleNextStep } = useCheckoutNavigation('deliveryMethod')
  const buttonLabel = useCheckoutButtonLabel('deliveryMethod')
  const { handleSetSplitShippingMethod, isPending } = useShippingSplit()
  const [chosen, setChosen] = useState<Record<string, string>>({})

  const entries = cart?.shippingSplit ?? []
  const queries = useQueries({
    queries: entries.map(({ key }) => ({
      queryKey: shippingMethodsKeys.forSplit(key),
      queryFn: () => checkoutService.getShippingMethods(key),
    })),
  })

  if (queries.some((q) => q.isLoading)) {
    return <LoadingSpinner className='size-6' />
  }
  if (queries.some((q) => q.error && !q.data)) {
    return <ErrorDisplay>{t('loadError')}</ErrorDisplay>
  }

  const methodsOf = (index: number) =>
    queries[index]?.data?.shippingMethods ?? []
  const selectedOf = (entry: SplitShippingResponse, index: number) =>
    chosen[entry.key] ?? initialMethod(entry, methodsOf(index))

  const handleContinue = async () => {
    for (const [index, entry] of entries.entries()) {
      const shippingMethodId = selectedOf(entry, index)
      if (!shippingMethodId) {
        return
      }
      if (shippingMethodId !== entry.shippingInfo?.shippingMethodId) {
        const updated = await handleSetSplitShippingMethod({
          key: entry.key,
          shippingMethodId,
        })
        if (!updated) {
          return
        }
      }
    }
    handleNextStep()
  }

  const ready = entries.every((entry, index) => !!selectedOf(entry, index))

  return (
    <>
      {entries.map((entry, index) => {
        const number = index + 1
        const methods = methodsOf(index)
        const count = entry.lines.reduce((sum, l) => sum + l.quantity, 0)
        return (
          <Card
            key={entry.key}
            scheme='gray'
            className='mb-4 p-6'
          >
            <h3 className='text-base font-bold text-gray-950'>
              {t('split.addressHeading', { number })}
            </h3>
            <SplitAddress entry={entry} />
            <p className='mb-4 text-sm text-gray-600'>
              {t('split.itemCount', { count })}
            </p>
            {methods.length === 0 ? (
              <p className='text-gray-600'>{t('noMethodsAvailable')}</p>
            ) : (
              <DeliveryMethodOptions
                shippingMethods={methods}
                selectedMethod={selectedOf(entry, index) ?? ''}
                ariaLabel={t('split.methodsLabel', { number })}
                onValueChange={(id) =>
                  setChosen((current) => ({ ...current, [entry.key]: id }))
                }
              />
            )}
          </Card>
        )
      })}
      {getNextStep('deliveryMethod') !== null && (
        <div className='mt-6 flex justify-end'>
          <Button
            variant='primary'
            scheme='red'
            onClick={handleContinue}
            disabled={!ready || isPending}
            className='w-full'
          >
            {buttonLabel}
          </Button>
        </div>
      )}
    </>
  )
}

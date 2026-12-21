'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { useCart } from '@/features/cart/cart-use-cart'
import { AddressStepActive } from './components/address-step/address-step-active'
import { ShippingSplitForm } from './components/shipping/shipping-split-form'
import { useSetAddress } from './hooks/use-set-address'
import { useShippingSplit } from './hooks/use-shipping-split'

export function ShippingActive() {
  const t = useTranslations('checkout.shipping.split')
  const labelId = useId()
  const hintId = useId()
  const { cart } = useCart()
  const { handleSetAddress: handleSetShippingAddress, isPending } =
    useSetAddress({
      addressType: 'shipping',
    })
  const { handleRemoveShippingSplit, isPending: isSplitPending } =
    useShippingSplit()
  const [split, setSplit] = useState(!!cart?.shippingSplit?.length)

  const handleSplitChange = async (checked: boolean) => {
    setSplit(checked)
    // Back to one address: a split the cart holds is removed, or payment would still wait for it
    if (!checked && cart?.shippingSplit?.length) {
      if (!(await handleRemoveShippingSplit())) {
        setSplit(true)
      }
    }
  }

  return (
    <>
      {cart?.splittable && (
        <label className='mb-6 flex cursor-pointer items-start gap-3'>
          <Checkbox
            checked={split}
            disabled={isSplitPending}
            onCheckedChange={(checked) => void handleSplitChange(!!checked)}
            aria-labelledby={labelId}
            aria-describedby={hintId}
            className='shrink-0'
          />
          <span className='text-sm text-gray-950'>
            <span id={labelId}>{t('toggle')}</span>
            <span
              id={hintId}
              className='block text-gray-600'
            >
              {t('toggleHint')}
            </span>
          </span>
        </label>
      )}
      {split ? (
        <ShippingSplitForm />
      ) : (
        <AddressStepActive
          stepId='shipping'
          addressType='shipping'
          onSetAddress={handleSetShippingAddress}
          isSetAddressPending={isPending}
          getCartAddress={(cart) => cart?.shippingAddress}
          getDefaultFlag={(data) => ({ ...data, isDefaultShipping: true })}
        />
      )}
    </>
  )
}

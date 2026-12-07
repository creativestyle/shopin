import { type FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'

type OrderAddress = NonNullable<OrderResponse['shippingAddress']>

interface OrderDetailAddressesProps {
  shippingAddress: OrderResponse['shippingAddress']
  billingAddress: OrderResponse['billingAddress']
}

const OrderDetailAddress: FC<{ title: string; address: OrderAddress }> = ({
  title,
  address,
}) => {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId}>
      <h3
        id={headingId}
        className='mb-2 font-medium'
      >
        {title}
      </h3>
      <div className='text-sm text-gray-600'>
        <p>
          {address.firstName} {address.lastName}
        </p>
        <p>
          {address.streetName} {address.streetNumber}
        </p>
        <p>
          {address.postalCode} {address.city}
        </p>
        <p>{address.country}</p>
      </div>
    </section>
  )
}

export const OrderDetailAddresses: FC<OrderDetailAddressesProps> = ({
  shippingAddress,
  billingAddress,
}) => {
  const t = useTranslations('orderHistory')

  if (!shippingAddress && !billingAddress) {
    return null
  }

  return (
    <div className='mt-6 grid grid-cols-1 gap-4 border-t border-gray-200 pt-4 md:grid-cols-2'>
      {shippingAddress && (
        <OrderDetailAddress
          title={t('shippingAddress')}
          address={shippingAddress}
        />
      )}
      {billingAddress && (
        <OrderDetailAddress
          title={t('billingAddress')}
          address={billingAddress}
        />
      )}
    </div>
  )
}

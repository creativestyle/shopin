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
      <h4
        id={headingId}
        className='mb-1 text-sm font-bold text-gray-950'
      >
        {title}
      </h4>
      <div className='text-sm break-words text-gray-700'>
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
    <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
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

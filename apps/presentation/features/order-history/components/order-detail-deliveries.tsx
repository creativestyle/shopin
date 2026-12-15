import { type FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import type {
  DeliveryResponse,
  OrderResponse,
  ParcelResponse,
} from '@core/contracts/order/order'

type OrderLine = OrderResponse['lineItems'][number]

interface OrderDetailDeliveriesProps {
  // Optional: a BFF older than the storefront answers without it
  deliveries?: DeliveryResponse[]
  lineItems: OrderLine[]
  locale: string
}

const OrderDetailParcel: FC<{ parcel: ParcelResponse }> = ({ parcel }) => {
  const t = useTranslations('orderHistory')

  const carrier = parcel.carrier && `${parcel.carrier} · `

  if (!parcel.trackingNumber) {
    return (
      <li className='text-gray-500'>
        {carrier}
        {t('trackingPending')}
      </li>
    )
  }

  return (
    <li className='flex flex-wrap items-baseline gap-x-2'>
      <span>
        {carrier}
        {t('trackingNumber', { trackingNumber: parcel.trackingNumber })}
      </span>
      {parcel.trackingUrl && (
        <a
          href={parcel.trackingUrl}
          target='_blank'
          rel='noopener noreferrer'
          aria-label={t('trackParcelLabel', {
            trackingNumber: parcel.trackingNumber,
          })}
          className='font-medium underline'
        >
          {t('trackParcel')}
        </a>
      )}
    </li>
  )
}

const OrderDetailDelivery: FC<{
  delivery: DeliveryResponse
  number: number
  lines: Map<string, OrderLine>
  locale: string
}> = ({ delivery, number, lines, locale }) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()

  return (
    <li>
      <section
        aria-labelledby={headingId}
        className='rounded-lg border border-gray-200 p-4'
      >
        <div className='mb-2 flex flex-wrap items-baseline justify-between gap-x-4'>
          <h4
            id={headingId}
            className='font-medium'
          >
            {t('deliveryNumber', { number })}
          </h4>
          <span className='text-xs text-gray-500'>
            {t('deliveryShippedOn', {
              date: new Date(delivery.createdAt).toLocaleDateString(locale, {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              }),
            })}
          </span>
        </div>
        <ul className='mb-3 space-y-1 text-sm'>
          {delivery.items.map((item) => {
            const line = lines.get(item.lineItemId)
            return (
              line && (
                <li
                  key={item.lineItemId}
                  className='flex justify-between gap-4'
                >
                  <span>{line.name}</span>
                  <span className='shrink-0 text-gray-500'>
                    {t('quantity')}: {item.quantity}
                  </span>
                </li>
              )
            )
          })}
        </ul>
        <ul
          aria-label={t('parcels')}
          className='space-y-1 border-t border-gray-200 pt-3 text-sm'
        >
          {delivery.parcels.map((parcel) => (
            <OrderDetailParcel
              key={parcel.id}
              parcel={parcel}
            />
          ))}
        </ul>
      </section>
    </li>
  )
}

/** Each delivery of the order with its items and parcels; nothing before the first. */
export const OrderDetailDeliveries: FC<OrderDetailDeliveriesProps> = ({
  deliveries,
  lineItems,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()

  if (!deliveries?.length) {
    return null
  }

  const lines = new Map(lineItems.map((line) => [line.id, line]))

  return (
    <section
      aria-labelledby={headingId}
      className='mb-6'
    >
      <h3
        id={headingId}
        className='mb-2 font-medium'
      >
        {t('deliveries')}
      </h3>
      <ul className='space-y-4'>
        {deliveries.map((delivery, index) => (
          <OrderDetailDelivery
            key={delivery.id}
            delivery={delivery}
            number={index + 1}
            lines={lines}
            locale={locale}
          />
        ))}
      </ul>
    </section>
  )
}

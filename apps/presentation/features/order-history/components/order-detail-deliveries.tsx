import { type FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import type {
  DeliveryResponse,
  OrderResponse,
  ParcelResponse,
} from '@core/contracts/order/order'
import { DELIVERIES_SECTION_ID } from './order-detail-status-card'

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

  const { trackingNumber, trackingUrl } = parcel

  if (!trackingNumber && !trackingUrl) {
    return (
      <li className='text-gray-600'>
        {carrier}
        {t('trackingPending')}
      </li>
    )
  }

  return (
    <li className='flex flex-wrap items-baseline gap-x-2'>
      <span>
        {carrier}
        {trackingNumber && t('trackingNumber', { trackingNumber })}
      </span>
      {trackingUrl && (
        <a
          href={trackingUrl}
          target='_blank'
          rel='noopener noreferrer'
          aria-label={
            trackingNumber
              ? t('trackParcelLabel', { trackingNumber })
              : t('trackParcelNewTab')
          }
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
  const items = delivery.items.flatMap((item) => {
    const line = lines.get(item.lineItemId)
    return line ? [{ ...item, name: line.name }] : []
  })

  return (
    <li className='border border-gray-100 p-4 md:px-8 md:py-6'>
      <div className='mb-2 flex flex-wrap items-baseline justify-between gap-x-4'>
        <h4 className='text-sm font-bold'>{t('deliveryNumber', { number })}</h4>
        <span className='text-xs text-gray-600'>
          {t('deliveryShippedOn', {
            date: new Date(delivery.createdAt).toLocaleDateString(locale, {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            }),
          })}
        </span>
      </div>
      {items.length > 0 && (
        <ul
          role='list'
          className='mb-3 space-y-1 text-sm'
        >
          {items.map((item) => (
            <li
              key={item.lineItemId}
              className='flex justify-between gap-4'
            >
              <span>{item.name}</span>
              <span className='shrink-0 text-gray-600'>
                {t('quantity')}: {item.quantity}
              </span>
            </li>
          ))}
        </ul>
      )}
      {delivery.parcels.length > 0 && (
        <ul
          role='list'
          aria-label={t('parcels')}
          className='space-y-1 border-t border-gray-100 pt-3 text-sm'
        >
          {delivery.parcels.map((parcel) => (
            <OrderDetailParcel
              key={parcel.id}
              parcel={parcel}
            />
          ))}
        </ul>
      )}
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
      id={DELIVERIES_SECTION_ID}
      aria-labelledby={headingId}
      className='scroll-mt-24'
    >
      <h3
        id={headingId}
        className='mb-4 font-bold uppercase'
      >
        {t('deliveries')}
      </h3>
      <ul
        role='list'
        className='space-y-4'
      >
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

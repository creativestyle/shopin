import { type FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import type { SplitShippingResponse } from '@core/contracts/cart/cart'
import type {
  DeliveryResponse,
  OrderResponse,
  ParcelResponse,
} from '@core/contracts/order/order'
import { useFormatAddressLines } from '@/features/address/use-format-address-lines'
import { DELIVERIES_SECTION_ID } from './order-detail-status-card'

type OrderLine = OrderResponse['lineItems'][number]

interface OrderDetailDeliveriesProps {
  // Optional: a BFF older than the storefront answers without it
  deliveries?: DeliveryResponse[]
  lineItems: OrderLine[]
  // Set when the order ships to several addresses: the deliveries are grouped by it
  shippingSplit?: SplitShippingResponse[]
  locale: string
}

type Numbered = { delivery: DeliveryResponse; number: number }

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
  headingLevel: 'h4' | 'h5'
}> = ({ delivery, number, lines, locale, headingLevel: Heading }) => {
  const t = useTranslations('orderHistory')
  const items = delivery.items.flatMap((item) => {
    const line = lines.get(item.lineItemId)
    return line ? [{ ...item, name: line.name }] : []
  })

  return (
    <li className='border border-gray-100 p-4 md:px-8 md:py-6'>
      <div className='mb-2 flex flex-wrap items-baseline justify-between gap-x-4'>
        <Heading className='text-sm font-bold'>
          {t('deliveryNumber', { number })}
        </Heading>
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

const DeliveryList: FC<{
  deliveries: Numbered[]
  lines: Map<string, OrderLine>
  locale: string
  headingLevel: 'h4' | 'h5'
}> = ({ deliveries, lines, locale, headingLevel }) => (
  <ul
    role='list'
    className='space-y-4'
  >
    {deliveries.map(({ delivery, number }) => (
      <OrderDetailDelivery
        key={delivery.id}
        delivery={delivery}
        number={number}
        lines={lines}
        locale={locale}
        headingLevel={headingLevel}
      />
    ))}
  </ul>
)

const DeliveryGroup: FC<{
  heading: string
  deliveries: Numbered[]
  lines: Map<string, OrderLine>
  locale: string
}> = ({ heading, deliveries, lines, locale }) => (
  <li>
    <h4 className='mb-2 text-sm font-bold'>{heading}</h4>
    <DeliveryList
      deliveries={deliveries}
      lines={lines}
      locale={locale}
      headingLevel='h5'
    />
  </li>
)

const AddressDeliveries: FC<{
  entry: SplitShippingResponse
  deliveries: Numbered[]
  lines: Map<string, OrderLine>
  locale: string
}> = ({ entry, ...group }) => {
  const t = useTranslations('orderHistory')
  const address = useFormatAddressLines(entry.address).join(', ')

  return (
    <DeliveryGroup
      heading={t('deliveriesTo', { address })}
      {...group}
    />
  )
}

/**
 * Each delivery of the order with its items and parcels; nothing before the first. An order shipped to several
 * addresses lists them under the address they went to, numbered across the order, and those naming none after them.
 */
export const OrderDetailDeliveries: FC<OrderDetailDeliveriesProps> = ({
  deliveries,
  lineItems,
  shippingSplit,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()

  if (!deliveries?.length) {
    return null
  }

  const lines = new Map(lineItems.map((line) => [line.id, line]))
  const numbered = deliveries.map((delivery, index) => ({
    delivery,
    number: index + 1,
  }))
  const groups = (shippingSplit ?? []).flatMap((entry) => {
    const own = numbered.filter((d) => d.delivery.shippingKey === entry.key)
    return own.length ? [{ entry, deliveries: own }] : []
  })
  const grouped = new Set(groups.flatMap((g) => g.deliveries))
  const rest = numbered.filter((d) => !grouped.has(d))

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
      {groups.length > 0 ? (
        <ul
          role='list'
          className='space-y-6'
        >
          {groups.map(({ entry, deliveries: own }) => (
            <AddressDeliveries
              key={entry.key}
              entry={entry}
              deliveries={own}
              lines={lines}
              locale={locale}
            />
          ))}
          {rest.length > 0 && (
            <DeliveryGroup
              heading={t('otherDeliveries')}
              deliveries={rest}
              lines={lines}
              locale={locale}
            />
          )}
        </ul>
      ) : (
        <DeliveryList
          deliveries={numbered}
          lines={lines}
          locale={locale}
          headingLevel='h4'
        />
      )}
    </section>
  )
}

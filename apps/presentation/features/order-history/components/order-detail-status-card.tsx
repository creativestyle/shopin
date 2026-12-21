'use client'

import { type FC, type ReactNode, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { urlPrefixToRfc } from '@config/constants'
import type { OrderResponse } from '@core/contracts/order/order'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import ChevronDownIcon from '@/public/icons/chevron-down.svg'
import { OrderStatusProgress } from './order-status-progress'
import { OrderStateBadge } from './order-state-badge'
import { OrderDetailAddresses } from './order-detail-addresses'

export const DELIVERIES_SECTION_ID = 'order-deliveries'

interface OrderDetailStatusCardProps {
  order: OrderResponse
  locale: string
}

const Fact: FC<{ term: string; children: ReactNode }> = ({
  term,
  children,
}) => (
  <div>
    <dt className='text-sm font-bold text-gray-950'>{term}</dt>
    <dd className='mt-1 text-sm break-words text-gray-700'>{children}</dd>
  </div>
)

// One tracking link opens the carrier's page; several lead to the deliveries
const TrackShipment: FC<{ order: OrderResponse }> = ({ order }) => {
  const t = useTranslations('orderHistory')
  const trackingUrls = (order.deliveries ?? []).flatMap((delivery) =>
    delivery.parcels.flatMap((parcel) =>
      parcel.trackingUrl ? [parcel.trackingUrl] : []
    )
  )

  if (trackingUrls.length === 0) {
    return null
  }

  const [onlyUrl] = trackingUrls

  return (
    <Button
      scheme='red'
      className='uppercase max-md:w-full'
      asChild
    >
      {trackingUrls.length === 1 ? (
        <a
          href={onlyUrl}
          target='_blank'
          rel='noopener noreferrer'
          aria-label={t('trackShipmentNewTab')}
        >
          {t('trackShipment')}
        </a>
      ) : (
        <a href={`#${DELIVERIES_SECTION_ID}`}>{t('trackShipment')}</a>
      )}
    </Button>
  )
}

export const OrderDetailStatusCard: FC<OrderDetailStatusCardProps> = ({
  order,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()
  const detailsId = useId()
  const [showDetails, setShowDetails] = useState(false)
  const hasAddresses = Boolean(
    order.shippingAddress || order.billingAddress || order.shippingSplit?.length
  )
  const payment = order.paymentInfo

  return (
    <section
      aria-labelledby={headingId}
      className='border border-gray-100'
    >
      <div className='bg-gray-50 p-4 md:p-8'>
        <div className='mb-6 flex flex-wrap items-center gap-2'>
          <h3
            id={headingId}
            className='font-bold uppercase'
          >
            {t('orderStatus')}
          </h3>
          <OrderStateBadge state={order.orderState} />
        </div>
        <div className='flex flex-col gap-6 md:flex-row md:items-start md:gap-8'>
          <div className='min-w-0 flex-1'>
            <OrderStatusProgress orderState={order.orderState} />
          </div>
          <TrackShipment order={order} />
        </div>
      </div>

      <div className='flex flex-col gap-4 border-t border-gray-100 p-4 md:flex-row md:items-start md:px-8 md:py-6'>
        <dl className='grid flex-1 grid-cols-2 gap-4 md:grid-cols-3'>
          <Fact term={t('orderDate')}>
            {new Date(order.createdAt).toLocaleString(urlPrefixToRfc(locale), {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Fact>
          {payment && (
            <Fact term={t('paymentStatus')}>
              {t('paymentStatusValue', {
                status: t(`paymentStates.${payment.status}`),
                method: payment.name ?? payment.method,
              })}
            </Fact>
          )}
          {order.shippingInfo && (
            <Fact term={t('shipping')}>
              {order.shippingInfo.shippingMethodName}
            </Fact>
          )}
        </dl>
        {hasAddresses && (
          <button
            type='button'
            aria-expanded={showDetails}
            aria-controls={detailsId}
            onClick={() => setShowDetails((shown) => !shown)}
            className='inline-flex min-h-6 cursor-pointer items-center gap-1 self-start text-sm text-gray-950 underline focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:outline-none'
          >
            {t('moreDetails')}
            <ChevronDownIcon
              aria-hidden='true'
              className={cn('size-4', showDetails && 'rotate-180')}
            />
          </button>
        )}
      </div>

      {hasAddresses && (
        <div
          id={detailsId}
          hidden={!showDetails}
          className='border-t border-gray-100 p-4 md:px-8 md:py-6'
        >
          <OrderDetailAddresses
            shippingAddress={order.shippingAddress}
            billingAddress={order.billingAddress}
            shippingSplit={order.shippingSplit}
            lineItems={order.lineItems}
          />
        </div>
      )}
    </section>
  )
}

import { type FC, useId } from 'react'
import { useTranslations } from 'next-intl'
import { urlPrefixToRfc } from '@config/constants'
import type { OrderResponse } from '@core/contracts/order/order'
import { OrderStatusProgress } from './order-status-progress'
import { OrderStateBadge } from './order-state-badge'

interface OrderDetailStatusCardProps {
  order: OrderResponse
  locale: string
}

export const OrderDetailStatusCard: FC<OrderDetailStatusCardProps> = ({
  order,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className='rounded-lg border border-gray-200 bg-gray-50 p-4 pt-3 md:p-8 md:pt-7'
    >
      <div className='mb-4 flex flex-wrap items-center gap-2'>
        <h3
          id={headingId}
          className='font-bold'
        >
          {t('orderStatus')}
        </h3>
        <OrderStateBadge state={order.orderState} />
      </div>
      <OrderStatusProgress orderState={order.orderState} />

      <div className='mt-6 grid grid-cols-2 gap-4 border-t border-gray-200 pt-4 md:grid-cols-4'>
        <div>
          <div className='text-xs font-bold text-gray-500'>
            {t('orderDate')}
          </div>
          <div className='mt-1 text-sm'>
            {new Date(order.createdAt).toLocaleDateString(
              urlPrefixToRfc(locale),
              {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              }
            )}
          </div>
        </div>

        {order.paymentInfo && (
          <div>
            <div className='text-xs font-bold text-gray-500'>
              {t('paymentMethod')}
            </div>
            <div className='mt-1 text-sm'>
              {order.paymentInfo.name ?? order.paymentInfo.method}
            </div>
          </div>
        )}

        {order.shippingInfo && (
          <div>
            <div className='text-xs font-bold text-gray-500'>
              {t('shipping')}
            </div>
            <div className='mt-1 text-sm'>
              {order.shippingInfo.shippingMethodName}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

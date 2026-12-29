'use client'

import { type FC, type MouseEvent, useId } from 'react'
import { Link } from '@/lib/navigation'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useOrderDetail } from './hooks/use-order-detail'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { Button } from '@/components/ui/button'
import ChevronLeftIcon from '@/public/icons/chevron-left.svg'
import { OrderDetailStatusCard } from './components/order-detail-status-card'
import { OrderDetailLineItem } from './components/order-detail-line-item'
import { OrderDetailSummary } from './components/order-detail-summary'
import { OrderDetailDeliveries } from './components/order-detail-deliveries'
import { OrderDetailReturns } from './components/order-detail-returns'
import { OrderAgainButton } from './components/order-again-button'

interface OrderHistoryDetailProps {
  orderId: string
}

export const OrderHistoryDetail: FC<OrderHistoryDetailProps> = ({
  orderId,
}) => {
  const locale = useLocale()
  const t = useTranslations('orderHistory')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { order, isLoading, error } = useOrderDetail(orderId)
  const itemsHeadingId = useId()

  const handleBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (searchParams.get('from') === 'orders' && window.history.length > 1) {
      e.preventDefault()
      router.back()
    }
  }

  if (isLoading) {
    return <LoadingSpinner className='size-6' />
  }

  if (error || !order) {
    return (
      <div className='py-4 text-center'>
        <ErrorDisplay
          centered
          className='mb-4'
        >
          {t('orderNotFound')}
        </ErrorDisplay>
        <Button
          variant='secondary'
          scheme='black'
          className='flex-1 text-center lg:flex-none'
          asChild
        >
          <Link href='/account/orders'>{t('backToOrders')}</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className='space-y-6'>
      <div className='lg:mb-4 lg:flex lg:items-center'>
        <div className='max-sm:mb-8 max-sm:w-full max-sm:justify-start max-sm:border-b max-sm:border-gray-100'>
          <Button
            variant='tertiary'
            scheme='black'
            size='auto'
            className='h-12'
            aria-label={t('backToOrders')}
            asChild
          >
            <Link
              href='/account/orders'
              onClick={handleBack}
            >
              <ChevronLeftIcon
                className='size-6'
                aria-hidden='true'
              />
              <span className='lg:hidden'>{t('backToOrders')}</span>
            </Link>
          </Button>
        </div>

        <h2 className='mb-4 text-2xl font-light break-words text-gray-950 lg:mb-0 lg:ml-2'>
          {t('orderTitle', { orderNumber: order.orderNumber })}
        </h2>

        <OrderAgainButton
          orderId={order.id}
          className='lg:ml-auto'
        />
      </div>

      <OrderDetailStatusCard
        order={order}
        locale={locale}
      />

      <div className='pt-6'>
        <h3
          id={itemsHeadingId}
          className='sr-only'
        >
          {t('items')}
        </h3>
        <ul
          role='list'
          aria-labelledby={itemsHeadingId}
        >
          {order.lineItems.map((item) => (
            <OrderDetailLineItem
              key={item.id}
              item={item}
              currency={order.currency}
              locale={locale}
            />
          ))}
        </ul>
      </div>

      <OrderDetailDeliveries
        deliveries={order.deliveries}
        lineItems={order.lineItems}
        shippingSplit={order.shippingSplit}
        locale={locale}
      />

      <OrderDetailReturns
        order={order}
        locale={locale}
      />

      <div className='grid gap-6 md:grid-cols-2'>
        <OrderDetailSummary
          order={order}
          locale={locale}
          className='md:col-start-2'
        />
      </div>
    </div>
  )
}

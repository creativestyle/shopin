'use client'

import { FC } from 'react'
import { Link } from '@/lib/navigation'
import { useTranslations } from 'next-intl'
import { useOrders } from './hooks/use-orders'
import { useOrderFilters } from './hooks/use-order-filters'
import { OrderHistoryFilters } from './components/order-history-filters'
import { OrderHistoryItem } from './components/order-history-item'
import { OrderHistoryRow } from './components/order-history-row'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import ChevronLeftIcon from '@/public/icons/chevron-left.svg'
import ChevronRightIcon from '@/public/icons/chevron-right.svg'

const COLUMN_KEYS = [
  'products',
  'date',
  'orderNumber',
  'price',
  'status',
] as const

export const OrderHistoryList: FC = () => {
  const t = useTranslations('orderHistory')
  const tAccount = useTranslations('account.myAccount')

  const filters = useOrderFilters()
  const { orderNumber, status, hasFilters, page: currentPage } = filters
  const { orders, total, limit, offset, isLoading, error } = useOrders({
    page: currentPage,
    orderNumber,
    status,
  })

  const filterBar = (
    <OrderHistoryFilters
      orderNumber={orderNumber}
      status={status}
      hasFilters={hasFilters}
      onOrderNumberChange={filters.setOrderNumber}
      onStatusChange={filters.setStatus}
      onClear={filters.clearFilters}
    />
  )

  if (isLoading) {
    return (
      <div className='space-y-4'>
        {hasFilters && filterBar}
        <LoadingSpinner className='size-6' />
      </div>
    )
  }

  if (error) {
    return <ErrorDisplay className='py-4'>{t('loadError')}</ErrorDisplay>
  }

  if (orders.length === 0 && currentPage === 1 && hasFilters) {
    return (
      <div className='space-y-4'>
        {filterBar}
        <div className='flex flex-col items-center py-8 text-center'>
          <p className='mb-4 text-gray-600'>{t('filters.noMatches')}</p>
          <Button
            variant='secondary'
            scheme='black'
            onClick={filters.clearFilters}
          >
            {t('filters.clear')}
          </Button>
        </div>
      </div>
    )
  }

  if (orders.length === 0 && currentPage === 1) {
    return (
      <div className='py-8 text-center'>
        <div className='flex w-full flex-col items-center px-0'>
          <p className='mb-4 text-gray-600'>{t('emptyOrders')}</p>

          <Button
            variant='secondary'
            scheme='black'
            className='flex-1 text-center lg:flex-none'
            asChild
          >
            <Link href='/'>{t('continueShopping')}</Link>
          </Button>
        </div>
      </div>
    )
  }

  const totalPages = Math.ceil(total / limit)
  const hasPrevious = currentPage > 1
  const hasNext = currentPage < totalPages

  return (
    <div className='space-y-4'>
      {filterBar}
      <div>
        <OrderHistoryRow className='hidden pb-3 lg:px-4'>
          {COLUMN_KEYS.map((key) => (
            <span
              key={key}
              className='text-xs font-bold text-gray-500'
            >
              {t(`columns.${key}`)}
            </span>
          ))}
          <span />
        </OrderHistoryRow>

        <ol
          role='list'
          aria-label={tAccount('ordersLabel')}
        >
          {orders.map((order) => (
            <li
              key={order.id}
              aria-label={t('orderNumber', { orderNumber: order.orderNumber })}
            >
              <OrderHistoryItem order={order} />
            </li>
          ))}
        </ol>

        <div className='flex items-center justify-between border-t border-gray-200 pt-4'>
          <div className='text-sm text-gray-600'>
            {t('showingResults', {
              from: offset + 1,
              to: Math.min(offset + limit, total),
              total,
            })}
          </div>
          {totalPages > 1 && (
            <div className='flex items-center gap-2'>
              <Button
                variant='secondary'
                scheme='black'
                size='sm'
                onClick={() => filters.goToPage(currentPage - 1)}
                disabled={!hasPrevious}
              >
                <ChevronLeftIcon className='h-4 w-4' />
                {t('previous')}
              </Button>
              <span className='px-3 py-1 text-sm'>
                {t('pageOf', { current: currentPage, total: totalPages })}
              </span>
              <Button
                variant='secondary'
                scheme='black'
                size='sm'
                onClick={() => filters.goToPage(currentPage + 1)}
                disabled={!hasNext}
              >
                {t('next')}
                <ChevronRightIcon className='h-4 w-4' />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

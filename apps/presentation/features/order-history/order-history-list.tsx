'use client'

import { FC, useEffect } from 'react'
import { Link } from '@/lib/navigation'
import { useTranslations } from 'next-intl'
import { useOrders } from './hooks/use-orders'
import { useOrderFilters } from './hooks/use-order-filters'
import {
  OrderHistoryFilters,
  ORDER_NUMBER_INPUT_ID,
} from './components/order-history-filters'
import { OrderHistoryItem } from './components/order-history-item'
import { OrderHistoryRow } from './components/order-history-row'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { cn } from '@/lib/utils'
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
  const {
    orderNumber,
    status,
    withReturns,
    hasFilters,
    page: currentPage,
  } = filters
  const { orders, total, limit, offset, isLoading, isPlaceholderData, error } =
    useOrders({
      page: currentPage,
      orderNumber,
      status,
      withReturns,
    })

  // A page past the last one (an old link, fewer orders now) goes to the last page there is
  const lastPage = Math.max(1, Math.ceil(total / limit))
  const isPastLastPage =
    !isLoading &&
    !isPlaceholderData &&
    !error &&
    orders.length === 0 &&
    currentPage > 1
  const { goToPage } = filters
  useEffect(() => {
    if (isPastLastPage) {
      goToPage(lastPage, { replace: true })
    }
  }, [isPastLastPage, lastPage, goToPage])

  // Clear unmounts with the filters; the order-number field stays, so focus goes there
  const clearFilters = () => {
    filters.clearFilters()
    document.getElementById(ORDER_NUMBER_INPUT_ID)?.focus()
  }

  // An empty list kept from the last filter is not an answer yet
  const isWaiting =
    isLoading || isPastLastPage || (isPlaceholderData && !orders.length)
  const isError = !isWaiting && Boolean(error)
  const isAnswered = !isWaiting && !isError
  const hasResults = isAnswered && orders.length > 0
  const isEmpty = isAnswered && !orders.length && currentPage === 1
  const noMatches = isEmpty && hasFilters
  const noReturns = noMatches && withReturns && !orderNumber && !status

  if (isEmpty && !hasFilters) {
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
  // The bar stays where the shopper used it while a filter loads or fails, also after a clear
  const showFilterBar =
    hasResults || hasFilters || isError || (isWaiting && isPlaceholderData)

  // One tree for every state, so the bar keeps its focus and the status region is mounted before its text changes
  return (
    <div className='space-y-4'>
      {showFilterBar && (
        <OrderHistoryFilters
          orderNumber={orderNumber}
          status={status}
          withReturns={withReturns}
          hasFilters={hasFilters}
          onOrderNumberChange={filters.setOrderNumber}
          onStatusChange={filters.setStatus}
          onWithReturnsChange={
            filters.returnsOn ? filters.setWithReturns : undefined
          }
          onClear={clearFilters}
        />
      )}
      {isWaiting && <LoadingSpinner className='size-6' />}
      {isError && (
        <ErrorDisplay className='py-4'>{t('loadError')}</ErrorDisplay>
      )}
      <div>
        {hasResults && (
          <>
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
                  aria-label={t('orderNumber', {
                    orderNumber: order.orderNumber,
                  })}
                >
                  <OrderHistoryItem order={order} />
                </li>
              ))}
            </ol>
          </>
        )}

        <div
          className={cn(
            hasResults &&
              'flex items-center justify-between border-t border-gray-200 pt-4',
            noMatches && 'flex flex-col items-center py-8 text-center'
          )}
        >
          <div
            role='status'
            className={cn(
              hasResults && 'text-sm text-gray-600',
              noMatches && 'mb-4 text-gray-600'
            )}
          >
            {noMatches &&
              t(noReturns ? 'filters.noReturns' : 'filters.noMatches')}
            {hasResults &&
              t('showingResults', {
                from: offset + 1,
                to: Math.min(offset + limit, total),
                total,
              })}
          </div>
          {noMatches && (
            <Button
              variant='secondary'
              scheme='black'
              onClick={clearFilters}
            >
              {t('filters.clear')}
            </Button>
          )}
          {hasResults && totalPages > 1 && (
            <div className='flex items-center gap-2'>
              <Button
                variant='secondary'
                scheme='black'
                size='sm'
                onClick={() => goToPage(currentPage - 1)}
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
                onClick={() => goToPage(currentPage + 1)}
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

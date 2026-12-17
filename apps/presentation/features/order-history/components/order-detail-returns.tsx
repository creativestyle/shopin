'use client'

import { type FC, useId, useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { ReturnTerms } from './return-terms'
import { OrderReturnDialog } from './order-return-dialog'

interface OrderDetailReturnsProps {
  order: OrderResponse
  locale: string
}

/** A delivered order's return terms and its returns action, and the status of each item returned. */
export const OrderDetailReturns: FC<OrderDetailReturnsProps> = ({
  order,
  locale,
}) => {
  const t = useTranslations('orderHistory.returns')
  const headingId = useId()
  const returnedHeadingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const { returnOptions } = order
  // Optional: a BFF older than the storefront answers without it
  const returnItems = order.returnItems ?? []

  if (!returnOptions && !returnItems.length) {
    return null
  }

  const names = new Map(order.lineItems.map((line) => [line.id, line.name]))
  const canReturn = returnOptions?.lines.some(
    (line) => line.returnableQuantity > 0
  )

  return (
    <section
      aria-labelledby={headingId}
      className='mb-6'
    >
      <h3
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className='mb-2 font-medium outline-none'
      >
        {t('title')}
      </h3>
      {returnOptions && (
        <div className='mb-4 flex flex-wrap items-center justify-between gap-3'>
          <ReturnTerms
            returnOptions={returnOptions}
            locale={locale}
          />
          {/* Mounted while nothing can go back too, so an open dialog keeps a refusal's message after the reload */}
          <OrderReturnDialog
            order={order}
            returnOptions={returnOptions}
            locale={locale}
            canReturn={Boolean(canReturn)}
            closeFocusRef={headingRef}
          />
        </div>
      )}
      {returnItems.length > 0 && (
        <>
          <h4
            id={returnedHeadingId}
            className='mb-2 text-sm font-medium'
          >
            {t('returnedItems')}
          </h4>
          <ul
            role='list'
            aria-labelledby={returnedHeadingId}
            className='space-y-2 rounded-lg border border-gray-200 p-4 text-sm'
          >
            {returnItems.map((item) => (
              <li
                key={item.id}
                className='flex flex-wrap items-baseline justify-between gap-x-4'
              >
                <span>
                  {t('itemLine', {
                    quantity: item.quantity,
                    name: names.get(item.lineItemId) ?? item.lineItemId,
                  })}
                  {item.reason && (
                    <span className='text-gray-500'>
                      {' · '}
                      {t(`reasons.${item.reason}`)}
                    </span>
                  )}
                </span>
                <span className='flex gap-3'>
                  <span className='text-xs text-gray-500'>
                    {t('requestedOn', {
                      date: new Date(item.createdAt).toLocaleDateString(
                        locale,
                        { day: '2-digit', month: '2-digit', year: 'numeric' }
                      ),
                    })}
                  </span>
                  <span className='font-medium'>
                    {t(`status.${item.status}`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

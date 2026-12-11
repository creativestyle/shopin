import { type FC } from 'react'
import Image from 'next/image'
import { imageProps } from '@/lib/image-loader'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { DecoratedPrice } from '@/components/ui/price/decorated-price'
import { calculateItemPrices, getUnitPrice } from '@/lib/line-item-prices'
import { labelForAttribute } from '@/lib/line-item-attributes'
import { cn } from '@/lib/utils'

type OrderLineItem = OrderResponse['lineItems'][number]

interface OrderDetailLineItemProps {
  item: OrderLineItem
  currency: string
  locale: string
}

// Platform labels as given; without them, attribute keys labelled as in the cart
function variantOf(
  item: OrderLineItem,
  labelFor: (key: string) => string
): { name: string; label: string; value: string; fromKey: boolean }[] {
  if (item.variantAttributes?.length) {
    return item.variantAttributes.map((attribute) => ({
      ...attribute,
      fromKey: false,
    }))
  }
  return Object.entries(item.attributes ?? {}).map(([name, value]) => ({
    name,
    label: labelFor(name),
    value,
    fromKey: true,
  }))
}

export const OrderDetailLineItem: FC<OrderDetailLineItemProps> = ({
  item,
  currency,
  locale,
}) => {
  const t = useTranslations('orderHistory')
  const tCart = useTranslations('cart')
  const { totalPrice, originalPrice } = calculateItemPrices(item)
  const isDiscounted = item.price.discountedPriceInCents !== undefined
  const variant = variantOf(item, (key) => labelForAttribute(key, tCart))
  const priceProps = {
    currency,
    fractionDigits: item.price.fractionDigits,
    locale,
    size: null,
    variant: isDiscounted ? ('discount' as const) : ('regular' as const),
    originalPriceClassName: 'text-sm text-gray-500',
  }

  return (
    <li className='flex gap-4 border-b border-gray-200 py-6 first:pt-0 last:border-0'>
      {item.imageUrl ? (
        <div className='relative h-24 w-20 shrink-0 overflow-hidden rounded border border-gray-200 bg-gray-50 sm:h-28 sm:w-28'>
          <Image
            {...imageProps(item.imageUrl)}
            src={item.imageUrl}
            alt={item.name}
            fill
            className='object-contain'
            sizes='(max-width: 640px) 80px, 112px'
          />
        </div>
      ) : (
        <div className='h-24 w-20 shrink-0 rounded border border-gray-200 bg-gray-100 sm:h-28 sm:w-28' />
      )}

      <div className='flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:justify-between sm:gap-6'>
        <div className='min-w-0'>
          <div className='text-sm font-bold break-words'>{item.name}</div>
          {item.sku && (
            <div className='mt-0.5 text-xs break-words text-gray-500'>
              {t('artNrLabel', { sku: item.sku })}
            </div>
          )}
          {variant.length > 0 && (
            <dl className='mt-2 space-y-0.5 text-sm text-gray-600'>
              {variant.map(({ name, label, value, fromKey }) => (
                <div
                  key={name}
                  className='flex flex-wrap gap-x-1'
                >
                  <dt className={cn(fromKey && 'capitalize')}>{label}:</dt>
                  <dd className='min-w-0 wrap-anywhere'>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <dl className='grid shrink-0 grid-cols-[1fr_auto] content-start gap-x-4 gap-y-1 text-sm sm:text-right'>
          <dt className='text-gray-500'>{t('unitPrice')}</dt>
          <dd className='justify-self-end'>
            <DecoratedPrice
              price={getUnitPrice(item)}
              originalPrice={
                isDiscounted ? item.price.regularPriceInCents : undefined
              }
              className='text-sm'
              {...priceProps}
            />
          </dd>
          <dt className='text-gray-500'>{t('quantity')}</dt>
          <dd className='justify-self-end'>{item.quantity}</dd>
          <dt className='font-bold'>{t('lineTotal')}</dt>
          <dd className='justify-self-end'>
            <DecoratedPrice
              price={totalPrice}
              originalPrice={originalPrice}
              className='text-sm font-bold'
              {...priceProps}
            />
          </dd>
        </dl>
      </div>
    </li>
  )
}

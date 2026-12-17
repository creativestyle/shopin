import { type FC } from 'react'
import Image from 'next/image'
import { imageProps } from '@/lib/image-loader'
import { useTranslations } from 'next-intl'
import type { OrderResponse } from '@core/contracts/order/order'
import { DecoratedPrice } from '@/components/ui/price/decorated-price'
import { calculateItemPrices, getUnitPrice } from '@/lib/line-item-prices'
import { labelForAttribute } from '@/lib/line-item-attributes'
import { formatPriceWithPrefix } from '@/lib/price-formatter'
import { cn } from '@/lib/utils'
import { WishlistToggleButton } from '@/features/wishlist/wishlist-toggle-button'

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
  const unitPrice = formatPriceWithPrefix(getUnitPrice(item), locale, {
    currency,
    fractionDigits: item.price.fractionDigits,
  })

  return (
    <li className='flex gap-4 border-b border-gray-100 py-6 first:pt-0 md:gap-8'>
      <div className='relative h-28 w-24 shrink-0 overflow-hidden bg-gray-50 md:h-44 md:w-36'>
        {item.imageUrl && (
          <Image
            {...imageProps(item.imageUrl)}
            src={item.imageUrl}
            alt={item.name}
            fill
            className='object-contain'
            sizes='(max-width: 767px) 96px, 144px'
          />
        )}
      </div>

      <div className='flex min-w-0 flex-1 flex-col gap-4 md:flex-row md:justify-between md:gap-6'>
        <div className='flex min-w-0 flex-col'>
          <div className='text-sm font-bold break-words text-gray-950 uppercase md:text-base'>
            {item.name}
          </div>
          {item.sku && (
            <div className='mt-0.5 text-xs break-words text-gray-600'>
              {t('artNrLabel', { sku: item.sku })}
            </div>
          )}
          {variant.length > 0 && (
            <dl className='mt-3 space-y-0.5 text-sm text-gray-700'>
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
          {item.quantity > 1 && (
            <p className='mt-1 text-sm text-gray-700'>
              <span className='sr-only'>{t('unitPrice')}: </span>
              {t('perUnit', { price: unitPrice })}
            </p>
          )}
          <WishlistToggleButton
            productId={item.productId}
            variantId={item.variantId}
            variant='cart'
            showText
            className='mt-4 self-start md:mt-auto md:pt-4'
          />
        </div>

        <dl className='flex shrink-0 items-end justify-between gap-4 md:flex-col md:items-end'>
          <div className='flex items-center gap-2 md:flex-col md:items-end'>
            <dt className='text-sm text-gray-700'>{t('quantity')}:</dt>
            <dd className='flex h-10 min-w-14 items-center justify-center rounded-full border border-gray-200 bg-gray-50 px-4 text-sm text-gray-600'>
              {item.quantity}
            </dd>
          </div>
          <div>
            <dt className='sr-only'>{t('lineTotal')}</dt>
            <dd>
              <DecoratedPrice
                price={totalPrice}
                originalPrice={originalPrice}
                currency={currency}
                fractionDigits={item.price.fractionDigits}
                locale={locale}
                size={null}
                stacked
                variant={isDiscounted ? 'discount' : 'regular'}
                className='text-sm font-bold md:text-base'
                originalPriceClassName='text-xs/[1.6] text-gray-600'
              />
            </dd>
          </div>
        </dl>
      </div>
    </li>
  )
}

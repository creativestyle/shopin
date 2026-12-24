import React, { useId } from 'react'
import Image from 'next/image'
import { Link } from '@/lib/navigation'
import { imageProps } from '@/lib/image-loader'
import type { LinkProps } from 'next/link'
import { cn } from '@/lib/utils'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { PriceBox } from '@/components/ui/price/price-box'
import { ProductCardWishlistButton } from '@/features/wishlist/product-card-wishlist-button'
import { getProductHref } from '@/lib/product-utils'
import { useTranslations } from 'next-intl'
import { Badges } from './badge/badges'

interface ProductCardProps extends Omit<LinkProps, 'href' | 'className'> {
  data: ProductCardResponse
  className?: string
  imageClassName?: string
  locale: string
  actions?: React.ReactNode
  imagePreload?: boolean
  imageEager?: boolean
}

export const ProductCard: React.FC<ProductCardProps> = ({
  data,
  className,
  imageClassName,
  actions,
  locale,
  imagePreload,
  imageEager,
  ...props
}) => {
  const href = getProductHref(data.slug, data.variantId)
  const t = useTranslations('productCard')
  const nameId = useId()
  return (
    <article
      aria-labelledby={nameId}
      className={cn(
        'group relative mx-auto flex w-full flex-col border-2 border-transparent bg-white transition-colors',
        'has-hover:border-gray-300 has-focus-visible:border-gray-300',
        className
      )}
    >
      <Link
        href={href}
        // Inside the card, above its image: a carousel's scroller clips the card's edges
        className='absolute inset-0 z-2 outline-none focus-visible:focus-ring-overlay'
        aria-label={t('linkAriaLabel', { name: data.name })}
        {...props}
      />

      <div
        className={cn(
          'pointer-events-none relative h-44 w-full overflow-hidden sm:h-52 md:h-76 lg:h-110',
          imageClassName
        )}
      >
        {data?.badges && data.badges.length > 0 && (
          <div className='pointer-events-auto absolute top-2 left-2 z-1 flex flex-col items-start gap-1'>
            <Badges badges={data.badges} />
          </div>
        )}
        <Image
          {...imageProps(data.image.src)}
          src={data.image.src}
          alt={data.image.alt || data.name}
          fill
          className='pointer-events-none absolute inset-0 h-full w-full max-w-none object-contain object-center'
          sizes='(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw'
          preload={imagePreload}
          loading={!imagePreload && imageEager ? 'eager' : undefined}
          fetchPriority={imagePreload ? 'high' : undefined}
        />

        <div className='pointer-events-auto'>
          <ProductCardWishlistButton
            productId={data.id}
            variantId={data.variantId}
          />
        </div>
      </div>

      <div className='pointer-events-none relative flex w-full shrink-0 grow flex-col items-center gap-2 bg-white px-4 py-3 lg:gap-4 lg:p-4'>
        <div className='relative flex w-full shrink-0 flex-col items-center gap-2'>
          <div className='relative flex w-full shrink-0 flex-col items-center gap-1'>
            <p
              id={nameId}
              className='w-min min-w-full text-center text-sm/[1.1] font-bold text-gray-700'
            >
              {data.name}
            </p>
          </div>

          {data.price && (
            <div className='relative flex w-full shrink-0 items-start justify-center'>
              <PriceBox
                price={data.price}
                locale={locale}
                size='small'
                omnibusPriceLabel={t('omnibusPrice')}
                omnibusInline
                priceClassName='text-base/[1.6] font-bold'
                originalPriceClassName='text-sm/[1.6] font-normal text-gray-500'
                className='min-h-px min-w-px shrink-0 grow basis-0 text-center text-base/[1.6] font-bold text-gray-950'
              />
            </div>
          )}
        </div>
        {actions && (
          <div className='pointer-events-auto relative z-2 mt-auto flex w-full shrink-0 flex-col gap-2'>
            {actions}
          </div>
        )}

        {!actions && (
          <div className='relative flex shrink-0 items-start gap-1 opacity-0 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-has-[>a:focus-visible]:opacity-100'></div>
        )}
        <div className='relative flex shrink-0 items-start gap-1 opacity-0 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-has-[>a:focus-visible]:opacity-100'></div>
      </div>
    </article>
  )
}

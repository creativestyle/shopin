import { getTranslations } from 'next-intl/server'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PriceBox } from '@/components/ui/price/price-box'
import { Badges } from '@/components/ui/badge/badges'
import { ConfigurableOptions } from '@/components/ui/configurable-options/configurable-options'
import { BuyBoxInfo } from './buy-box-info'
import { getProductStock, PRODUCT_STOCK_STATUS_ID } from '../product-stock'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { formatPriceWithPrefix } from '@/lib/price-formatter'

const PRICE_TIERS_LABEL_ID = 'product-price-tiers'

export interface BuyBoxProps {
  product: ProductDetailsResponse
  locale: string
  /** CTA buttons (e.g. Add to cart, Add to wishlist) passed from the parent. */
  ctas?: ReactNode
  selectedOptions?: Record<string, string>
  onChangeOption?: (key: string, value: string) => void
  className?: string
}

export async function BuyBox({
  product,
  locale,
  ctas,
  className,
}: BuyBoxProps) {
  const t = await getTranslations('product')
  const stock = product.price ? getProductStock(product) : 'inStock'
  const stockMessage =
    stock === 'outOfStock'
      ? t('buyBox.productOutOfStock')
      : stock === 'variantOutOfStock'
        ? t('buyBox.variantOutOfStock')
        : undefined
  // The terms the return flow checks against; none while returns are off
  const { returns } = await getStoreConfig()
  const returnCost =
    returns &&
    (returns.cost.discountedPriceInCents ?? returns.cost.regularPriceInCents)

  return (
    <aside
      className={cn(
        'flex w-full flex-col gap-4 pb-4 pl-0 lg:max-w-120 lg:pl-6',
        className
      )}
    >
      {!!product.badges?.length && <Badges badges={product.badges} />}
      <div className='flex flex-col gap-1'>
        <h1 className='text-xl/[1.2] text-gray-950'>{product.name}</h1>
      </div>

      {product.price ? (
        <PriceBox
          price={product.price}
          locale={locale}
          recommendedRetailPriceLabel={t('buyBox.recommendedRetailPrice')}
          omnibusPriceLabel={t('buyBox.omnibusPrice')}
          footer={t('buyBox.taxNote')}
        />
      ) : (
        <p className='text-sm/[1.6] text-gray-600'>{t('buyBox.notSoldHere')}</p>
      )}

      {!!product.price?.tiers?.length && (
        <div className='text-sm/[1.6] text-gray-950'>
          <p
            id={PRICE_TIERS_LABEL_ID}
            className='font-bold'
          >
            {t('buyBox.priceTiers')}
          </p>
          <ul
            role='list'
            aria-labelledby={PRICE_TIERS_LABEL_ID}
          >
            {product.price.tiers.map(
              ({ minimumQuantity, unitPriceInCents }) => (
                <li key={minimumQuantity}>
                  {t('buyBox.priceTier', {
                    quantity: minimumQuantity,
                    price: formatPriceWithPrefix(
                      unitPriceInCents,
                      locale,
                      product.price!
                    ),
                  })}
                </li>
              )
            )}
          </ul>
        </div>
      )}

      {product.configurableOptions &&
        product.configurableOptions.length > 0 && (
          <>
            <div className='h-px bg-gray-200' />
            <ConfigurableOptions
              options={product.configurableOptions}
              variants={product.variants}
              renderedVariantId={product.variantId}
            />
          </>
        )}

      {ctas != null && (
        <div>
          <div className='flex items-center gap-3'>{ctas}</div>
          {/* Always mounted, so picking a sold-out variant announces the message */}
          <p
            id={PRODUCT_STOCK_STATUS_ID}
            role='status'
            className={cn(
              'text-sm/[1.6] font-bold text-gray-950',
              stockMessage && 'mt-2'
            )}
          >
            {stockMessage}
          </p>
        </div>
      )}

      <BuyBoxInfo
        deliveryEstimate={product.deliveryEstimate}
        returnsPolicyLabel={
          returns
            ? t('buyBox.benefits.returnsPolicy', { days: returns.windowDays })
            : undefined
        }
        returnCostLabel={
          returns
            ? returnCost
              ? t('buyBox.benefits.returnCost', {
                  cost: formatPriceWithPrefix(returnCost, locale, {
                    currency: returns.cost.currency,
                    fractionDigits: returns.cost.fractionDigits,
                  }),
                })
              : t('buyBox.benefits.freeReturn')
            : undefined
        }
      />
    </aside>
  )
}

import { getTranslations } from 'next-intl/server'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PriceBox } from '@/components/ui/price/price-box'
import { Badges } from '@/components/ui/badge/badges'
import { BuyBoxInfo } from './buy-box-info'
import { ProductConfigurableOptions } from './product-configurable-options'
import { ProductStockStatus } from './product-stock-status'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { formatPriceWithPrefix } from '@/lib/price-formatter'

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
  const stockProduct = {
    id: product.id,
    variantId: product.variantId,
    variants: product.variants,
  }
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

      {product.configurableOptions &&
        product.configurableOptions.length > 0 && (
          <>
            <div className='h-px bg-gray-200' />
            <ProductConfigurableOptions
              product={stockProduct}
              options={product.configurableOptions}
            />
          </>
        )}

      {ctas != null && (
        <div>
          <div className='flex items-center gap-3'>{ctas}</div>
          <ProductStockStatus
            product={stockProduct}
            sold={!!product.price}
          />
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

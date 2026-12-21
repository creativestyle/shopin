'use client'

import type { ConfigurableOptionResponse } from '@core/contracts/product/configurable-option'
import { ConfigurableOptions } from '@/components/ui/configurable-options/configurable-options'
import { type StockProduct, useFreshVariants } from '../hooks/use-product-stock'

/** The product's options, sold-out values marked by the stock read when the page is viewed. */
export function ProductConfigurableOptions({
  product,
  options,
}: {
  product: StockProduct
  options: ConfigurableOptionResponse[]
}) {
  return (
    <ConfigurableOptions
      options={options}
      variants={useFreshVariants(product)}
      renderedVariantId={product.variantId}
    />
  )
}

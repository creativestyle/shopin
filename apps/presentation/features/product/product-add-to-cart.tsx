'use client'

import { AddToCart } from '@/features/cart/cart-add-to-cart'
import { PRODUCT_STOCK_STATUS_ID } from './product-stock'
import { type StockProduct, useProductStock } from './hooks/use-product-stock'

/** The product page's Add to cart: unavailable while the stock read when the page is viewed has none of the variant. */
export function ProductAddToCart({
  product,
  className,
}: {
  product: StockProduct
  className?: string
}) {
  const stock = useProductStock(product)
  return (
    <AddToCart
      className={className}
      productId={product.id}
      variantId={product.variantId}
      outOfStock={stock !== 'inStock'}
      describedBy={PRODUCT_STOCK_STATUS_ID}
    />
  )
}

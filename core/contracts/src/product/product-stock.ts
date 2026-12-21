import { z } from 'zod'

/** Most variants one stock read takes. */
export const PRODUCT_STOCK_MAX_VARIANTS = 100

export const ProductIdSchema = z
  .string()
  .min(1, 'Product ID is required')
  .max(255, 'Product ID is too long')

/** The variants to read, comma-separated in the query (`variantIds=1,2`). */
export const ProductStockVariantIdsSchema = z
  .string()
  .transform((value) => [...new Set(value.split(','))])
  .pipe(
    z
      .array(z.string().min(1).max(255))
      .min(1, 'At least one variant ID is required')
      .max(PRODUCT_STOCK_MAX_VARIANTS, 'Too many variant IDs')
  )

/** Each variant's stock read when asked, never from a cache: what the product page's buy box shows. */
export const ProductStockResponseSchema = z.object({
  variants: z.array(
    z.object({
      id: z.string(),
      /** As on the product page (at most CART_LINE_ITEM_MAX_QUANTITY); 0 when the variant can no longer be bought, absent when no stock is tracked. */
      availableQuantity: z.number().int().nonnegative().optional(),
    })
  ),
})

export type ProductStockResponse = z.infer<typeof ProductStockResponseSchema>

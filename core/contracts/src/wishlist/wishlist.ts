import { z } from 'zod'
import { MAX_WISHLIST_ITEMS_PER_PAGE } from '@config/constants'
import { ProductCardResponseSchema } from '../product-collection/product-card'
import { PageSchema } from '../product-collection/product-collection-page'

export const WishlistItemResponseSchema = z.object({
  id: z.string(), // Line item ID in shopping list (for remove operations)
  product: ProductCardResponseSchema, // Product card data
})

export type WishlistItemResponse = z.infer<typeof WishlistItemResponseSchema>

export const WishlistResponseSchema = z.object({
  id: z.string(),
  version: z.number().optional(),
  items: z.array(WishlistItemResponseSchema),
  itemCount: z.number(),
})

export type WishlistResponse = z.infer<typeof WishlistResponseSchema>

/** Query params; without both, the whole wishlist is answered. */
export const WishlistPageSchema = PageSchema.unwrap()
export const WishlistLimitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_WISHLIST_ITEMS_PER_PAGE)
  .optional()

export const AddToWishlistRequestSchema = z.object({
  productId: z.string().min(1).max(256),
  variantId: z.string().max(255).optional(),
})

export type AddToWishlistRequest = z.infer<typeof AddToWishlistRequestSchema>

export const RemoveFromWishlistRequestSchema = z.object({
  lineItemId: z.string(),
})

export type RemoveFromWishlistRequest = z.infer<
  typeof RemoveFromWishlistRequestSchema
>

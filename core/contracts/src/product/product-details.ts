import { z } from 'zod'
import { ProductGalleryResponseSchema } from './product-gallery'
import { TieredPriceResponseSchema } from '../core/basic-price'
import { BadgeResponseSchema } from '../core/badge'
import { BaseEntityResponseSchema } from '../core/base-entity'
import { ConfigurableOptionResponseSchema } from './configurable-option'

export const ProductDetailsResponseSchema = BaseEntityResponseSchema.extend({
  variantId: z.string(),
  // Absent when the product has no price in the store currency (not sellable there).
  price: TieredPriceResponseSchema.optional(),
  gallery: ProductGalleryResponseSchema,
  description: z.string(),
  seoText: z.string().optional(),
  badges: z.array(BadgeResponseSchema).optional(),
  deliveryEstimate: z.string().optional(),
  configurableOptions: z.array(ConfigurableOptionResponseSchema).optional(),
  variants: z
    .array(
      z.object({
        id: z.string(),
        /** Units left to buy, at most CART_LINE_ITEM_MAX_QUANTITY (raw stock stays hidden); absent when the platform tracks no stock for the variant (always available). */
        availableQuantity: z.number().int().nonnegative().optional(),
        attributes: z.array(
          z.object({
            name: z.string(),
            label: z.string(),
            value: z.string(),
          })
        ),
      })
    )
    .optional(),
  /**
   * Product slug per RFC 5646 locale (e.g. { 'en-US': 'red-shoes', 'de-DE': 'rote-schuhe' }).
   * Used by the language switcher to resolve the localized product URL.
   */
  slugByLocale: z.record(z.string(), z.string()).optional(),
})

export type ProductDetailsResponse = z.infer<
  typeof ProductDetailsResponseSchema
>

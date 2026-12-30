import { z } from 'zod'
import { PriceApiResponseSchema } from './price'
import { ImageApiResponseSchema } from './image'
import { AttributeApiResponseSchema } from './attribute'
import { AssetApiResponseSchema } from './asset'

export const ProductVariantApiResponseSchema = z.object({
  id: z.number(),
  sku: z.string().optional(),
  price: PriceApiResponseSchema.optional(),
  prices: z.array(PriceApiResponseSchema).optional(),
  attributes: z.array(AttributeApiResponseSchema).optional(),
  images: z.array(ImageApiResponseSchema).optional(),
  // Videos and 360° views; see mappers/gallery.ts
  assets: z.array(AssetApiResponseSchema).optional(),
  // Stock without a supply channel; absent when the variant has no inventory entry
  availability: z
    .object({ availableQuantity: z.number().optional() })
    .optional(),
})

export type ProductVariantApiResponse = z.infer<
  typeof ProductVariantApiResponseSchema
>

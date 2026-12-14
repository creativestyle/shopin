import { z } from 'zod'
import { PriceApiResponseSchema } from './price'
import { ImageApiResponseSchema } from './image'
import { AttributeApiResponseSchema } from './attribute'

export const ProductVariantApiResponseSchema = z.object({
  id: z.number(),
  sku: z.string().optional(),
  price: PriceApiResponseSchema.optional(),
  prices: z.array(PriceApiResponseSchema).optional(),
  attributes: z.array(AttributeApiResponseSchema).optional(),
  images: z.array(ImageApiResponseSchema).optional(),
  // Stock without a supply channel; absent when the variant has no inventory entry
  availability: z
    .object({ availableQuantity: z.number().optional() })
    .optional(),
})

export type ProductVariantApiResponse = z.infer<
  typeof ProductVariantApiResponseSchema
>

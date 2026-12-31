import { z } from 'zod'
import { ProductVariantApiResponseSchema } from './product-variant'

/** Variants of a Modular project as resources of their own; `attributes` holds the product's too, stock is not in it. */
export const VariantProjectionPagedQueryApiResponseSchema = z.object({
  results: z.array(
    ProductVariantApiResponseSchema.omit({ id: true }).extend({
      // Its number within the product: an embedded variant's `id`
      variantId: z.number(),
      product: z.object({ id: z.string() }),
      default: z.boolean().optional(),
    })
  ),
  total: z.number(),
})

export type VariantProjectionApiResponse = z.infer<
  typeof VariantProjectionPagedQueryApiResponseSchema
>['results'][number]

import { z } from 'zod'
import { AttributeApiResponseSchema } from './attribute'
import { LocalizedStringApiResponseSchema } from './localized-string'
import { ImageApiResponseSchema } from './image'

export const ProductVariantTailoringApiResponseSchema = z.object({
  id: z.number().optional(),
  sku: z.string().optional(),
  images: z.array(ImageApiResponseSchema).optional(),
  attributes: z.array(AttributeApiResponseSchema).optional(),
})

export const ProductTailoringDataApiResponseSchema = z.object({
  name: LocalizedStringApiResponseSchema.optional(),
  description: LocalizedStringApiResponseSchema.optional(),
  slug: LocalizedStringApiResponseSchema.optional(),
  metaTitle: LocalizedStringApiResponseSchema.optional(),
  metaDescription: LocalizedStringApiResponseSchema.optional(),
  attributes: z.array(AttributeApiResponseSchema).optional(),
  variants: z.array(ProductVariantTailoringApiResponseSchema).optional(),
})

export const ProductTailoringApiResponseSchema = z.object({
  id: z.string(),
  product: z.object({ id: z.string() }),
  published: z.boolean(),
  current: ProductTailoringDataApiResponseSchema,
})

export const ProductTailoringPagedQueryApiResponseSchema = z.object({
  results: z.array(ProductTailoringApiResponseSchema),
})

export type ProductTailoringDataApiResponse = z.infer<
  typeof ProductTailoringDataApiResponseSchema
>

import { z } from 'zod'
import { LocalizedStringApiResponseSchema } from './localized-string'

export const AttributeGroupApiResponseSchema = z.object({
  key: z.string().optional(),
  name: LocalizedStringApiResponseSchema,
  // `key` is the attribute's name
  attributes: z.array(z.object({ key: z.string() })),
})

export const AttributeGroupPagedQueryApiResponseSchema = z.object({
  results: z.array(AttributeGroupApiResponseSchema),
})

export type AttributeGroupApiResponse = z.infer<
  typeof AttributeGroupApiResponseSchema
>

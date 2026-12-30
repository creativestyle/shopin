import { z } from 'zod'
import { LocalizedStringApiResponseSchema } from './localized-string'

export const AssetSourceApiResponseSchema = z.object({
  uri: z.string(),
  contentType: z.string().optional(),
})

export const AssetApiResponseSchema = z.object({
  sources: z.array(AssetSourceApiResponseSchema),
  name: LocalizedStringApiResponseSchema,
  description: LocalizedStringApiResponseSchema.optional(),
  tags: z.array(z.string()).optional(),
})

export type AssetApiResponse = z.infer<typeof AssetApiResponseSchema>

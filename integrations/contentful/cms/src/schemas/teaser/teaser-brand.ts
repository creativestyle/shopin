import { z } from 'zod'
import { ContentfulImageApiResponseSchema } from '../image'
import { LinkEntryApiResponseSchema } from '../link'
import { linkedItems } from '../linked-items'

const TeaserBrandItemApiResponseSchema = z.object({
  image: ContentfulImageApiResponseSchema,
  caption: z.string().optional().nullable(),
  link: LinkEntryApiResponseSchema.optional().nullable(),
})

export const TeaserBrandApiResponseSchema = z.object({
  __typename: z.literal('TeaserBrand'),
  title: z.string().optional().nullable(),
  brandItemsCollection: z
    .object({
      items: linkedItems(TeaserBrandItemApiResponseSchema),
    })
    .optional()
    .nullable(),
})

export type TeaserBrandApiResponse = z.infer<
  typeof TeaserBrandApiResponseSchema
>

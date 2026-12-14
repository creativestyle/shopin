import { z } from 'zod'

export const CommercetoolsStoreApiResponseSchema = z.object({
  id: z.string().optional(),
  countries: z.array(z.object({ code: z.string().length(2) })).optional(),
  distributionChannels: z.array(z.object({ id: z.string() })).optional(),
  /** Read with `productSelections[*].productSelection` expanded, for each selection's mode */
  productSelections: z
    .array(
      z.object({
        productSelection: z.object({
          id: z.string(),
          obj: z.object({ mode: z.string().optional() }).optional(),
        }),
        active: z.boolean(),
      })
    )
    .optional(),
})

export type CommercetoolsStoreApiResponse = z.infer<
  typeof CommercetoolsStoreApiResponseSchema
>

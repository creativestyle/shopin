import { z } from 'zod'

/** Which integration serves each category for the request: the shop config's, or a demo visitor's choice. */
export const CapabilitiesResponseSchema = z.object({
  demo: z.boolean(),
  /** `shop` on the config's defaults, else the visitor's selection (demo) */
  selection: z.string(),
  /** null where the shop leaves the category out (search then is the commerce integration's own) */
  integrations: z.object({
    commerce: z.string(),
    search: z.string().nullable(),
    cms: z.string().nullable(),
    psp: z.string().nullable(),
    auth: z.string().nullable(),
  }),
})

export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponseSchema>

export type CapabilityCategory = keyof CapabilitiesResponse['integrations']

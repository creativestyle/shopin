import { z } from 'zod'

const CategorySchema = z.enum([
  'commerce',
  'search',
  'cms',
  'psp',
  'auth',
  'bot-protection',
])

/** Which integration serves each category for the request: the shop config's, or a demo visitor's choice. */
export const CapabilitiesResponseSchema = z.object({
  demo: z.boolean(),
  /** `shop` on the config's defaults, else the visitor's selection (demo) */
  selection: z.string(),
  /** null where the shop leaves the category out (search then is the commerce integration's own) */
  integrations: z.object({
    'commerce': z.string(),
    'search': z.string().nullable(),
    'cms': z.string().nullable(),
    'psp': z.string().nullable(),
    'auth': z.string().nullable(),
    'bot-protection': z.string().nullable(),
  }),
  /** Categories whose platform rejected the credentials at start; they answer 503. A fixed reason, nothing more. */
  unavailable: z.partialRecord(
    CategorySchema,
    z.literal('credentials-rejected')
  ),
  /** Demo only: per category, the integrations it started without because their variables are unset (ids, never the
   * variables' names). A selection naming one is served the defaults. */
  leftOut: z.partialRecord(CategorySchema, z.array(z.string())),
})

export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponseSchema>

export type CapabilityCategory = z.infer<typeof CategorySchema>

/** The `code` of a 503 from a category marked unavailable: it names the category, nothing else. */
export const unavailableCode = (category: CapabilityCategory) =>
  `${category}-unavailable`

export const UNAVAILABLE_CODES = CategorySchema.options.map(unavailableCode)

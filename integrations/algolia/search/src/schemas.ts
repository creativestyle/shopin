import { z } from 'zod'
import { FACETABLE_TYPES } from '@config/constants'
import { buildAlgoliaFieldNames } from './mappers/algolia-query-utils'

// Algolia's answers: only what the mappers read is checked, any other field passes. A record's field can be missing
// (a product without a price, an index synced by an older version), a wrong type cannot.
const text = z.string().nullish()
const number = z.number().nullish()

const HitSchema = z.looseObject({
  objectID: z.string(),
  slug: z.record(z.string(), z.string()).nullish(),
  variantId: z.string().optional(),
  variantCount: z.number().optional(),
  imageUrl: text,
  imageAlt: text,
})

/** A product record; its name and price fields are named per language (`buildAlgoliaFieldNames`). */
export type AlgoliaProductHit = z.infer<typeof HitSchema>

const hitsIn = (language: string) => {
  const { langKey, nameAttr } = buildAlgoliaFieldNames(language)
  const price = `price_${langKey}`
  // Typed without the names: TypeScript would give every field of the record their type
  const named: Record<never, z.ZodType> = {
    [nameAttr]: text,
    [`${price}_centAmount`]: number,
    [`${price}_currency`]: text,
    [`${price}_fractionDigits`]: number,
    [`${price}_discountedCentAmount`]: number,
    [`${price}_rrpCentAmount`]: number,
    [`${price}_omnibusCentAmount`]: number,
  }
  return z.array(HitSchema.extend(named))
}

/** Counts per term, per facet; Algolia leaves it out when no facet was asked for or matched. */
const facets = z.record(z.string(), z.record(z.string(), z.number())).optional()

export const suggestionsSchema = (language: string) =>
  z.object({ hits: hitsIn(language) })

export const resultsSchema = (language: string) =>
  z.object({ hits: hitsIn(language), nbHits: z.number(), facets })

// Asked for no hits: the empty list only shows that it is a search answer
export const CountsSchema = z.object({ hits: z.array(z.unknown()), facets })

export const PriceStatsSchema = z.object({
  hits: z.array(z.unknown()),
  facets_stats: z
    .record(z.string(), z.object({ min: z.number(), max: z.number() }))
    .optional(),
})

export type AlgoliaPriceStats = z.infer<typeof PriceStatsSchema>

const AttributeMetadataSchema = z.object({
  name: z.string(),
  label: z.record(z.string(), z.string()),
  fieldType: z.enum([...FACETABLE_TYPES]),
})

/** A filterable attribute, as the index sync writes it into the index's `userData`. */
export type AttributeMetadata = z.infer<typeof AttributeMetadataSchema>

export const SettingsSchema = z.object({
  userData: z
    .object({
      filterableAttributes: z.array(AttributeMetadataSchema).nullish(),
    })
    .nullish(),
})

import { z } from 'zod'

export const FacetTermSchema = z.object({
  term: z.string(),
  label: z.string(),
  count: z.number().int().min(0),
  colorHex: z.string().optional(),
})

export type FacetTerm = z.infer<typeof FacetTermSchema>

export const FacetDisplayTypeSchema = z.enum(['color', 'size', 'text'])

export type FacetDisplayType = z.infer<typeof FacetDisplayTypeSchema>

export const FacetSchema = z.object({
  name: z.string(),
  label: z.string(),
  displayType: FacetDisplayTypeSchema,
  terms: z.array(FacetTermSchema),
})

export type Facet = z.infer<typeof FacetSchema>

const read = (text: string) => text.trim().toLocaleLowerCase()
const spelledOut = (name: string) => name.replace(/[-_\s]+/g, ' ').trim()

/** The names spelled out, without the leading words all of them share */
function distinctParts(names: string[]): string[] {
  const words = names.map((name) => spelledOut(name).split(' '))
  const first = words[0] ?? []
  let shared = 0
  while (words.every((w) => w.length > shared && w[shared] === first[shared])) {
    shared++
  }
  return words.map((w) => w.slice(shared).join(' '))
}

/**
 * No two labels alike: of facets sharing a label one keeps it, the others get what sets their attribute name apart,
 * "Scale" and "Scale (length)" for demo_scale and demo_scale_length.
 */
export function withDistinctFacetLabels(facets: Facet[]): Facet[] {
  const groups = new Map<string, Facet[]>()
  for (const facet of facets) {
    groups.set(read(facet.label), [
      ...(groups.get(read(facet.label)) ?? []),
      facet,
    ])
  }
  const labels = new Map<Facet, string>()
  for (const [label, group] of groups) {
    if (group.length < 2) {
      continue
    }
    const names = group.map((facet) => facet.name)
    const parts = distinctParts(names)
    const readsAsLabel = (texts: string[]) =>
      texts.findIndex((text) => read(text) === label)
    let plain = readsAsLabel(names.map(spelledOut))
    if (plain === -1) {
      plain = readsAsLabel(parts)
    }
    if (plain === -1) {
      plain = parts.indexOf('')
    }
    const notes = parts.map((part, i) => part || spelledOut(names[i] ?? ''))
    const others = notes.filter((_, i) => i !== plain).map(read)
    const alike = new Set(others).size !== others.length
    group.forEach((facet, i) => {
      if (i !== plain) {
        labels.set(
          facet,
          `${facet.label.trim()} (${alike ? facet.name : notes[i]})`
        )
      }
    })
  }
  return facets.map((facet) => {
    const label = labels.get(facet)
    return label === undefined ? facet : { ...facet, label }
  })
}

export const FacetsResponseSchema = z.array(FacetSchema)

export type FacetsResponse = z.infer<typeof FacetsResponseSchema>

export const AppliedFilterSchema = z.object({
  name: z.string(),
  value: z.string(),
})

export type AppliedFilter = z.infer<typeof AppliedFilterSchema>

export const AppliedFiltersSchema = z.array(AppliedFilterSchema)

export type AppliedFilters = z.infer<typeof AppliedFiltersSchema>

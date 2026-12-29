import { z } from 'zod'

/** A collection's linked entries: Contentful answers null for one it cannot resolve (unpublished or gone), dropped here. */
export function linkedItems<T extends z.ZodType>(item: T) {
  return z
    .array(item.nullable())
    .transform((items) =>
      items.filter((value): value is z.output<T> => value !== null)
    )
}

import { z } from 'zod'

/**
 * An order or address id in a route path. Any platform's format passes, not only UUIDs, except characters with a
 * meaning in a URL path: the integration puts the id into its platform's URL.
 */
export const PathIdSchema = z
  .string()
  .max(256)
  .regex(/^[\w-][\w.:=+~-]*$/)

/** A slug in any script; no quotes, backslashes or control characters, which a platform's query text may not take. */
export const SLUG_FORMAT = /^[^"\\\p{Cc}]+$/u

import { z } from 'zod'
import { listLocales } from '@config/constants'
import { isSafeDraftRedirectPath } from './draft-mode'

/** Where the draft routes send an editor: a configured locale prefix and a slug that stays on the site. */
export const DraftTargetSchema = z
  .object({
    locale: z.enum(listLocales().map((l) => l.urlPrefix)),
    slug: z.string().transform((slug) => slug.replace(/^\/+|\/+$/g, '')),
  })
  .refine(({ locale, slug }) => isSafeDraftRedirectPath(locale, slug))

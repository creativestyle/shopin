import { z } from 'zod'
import { PageResponseSchema } from '../page/page'
import { TeaserResponseSchema } from './teaser'
import { SLUG_FORMAT } from '../core/path-params'

/**
 * Path param: content page slug. The storefront encodes the segment Next.js gives it still encoded, so one encoding is
 * left here: decoded first, then checked.
 */
export const ContentSlugSchema = z
  .string()
  .transform((encoded, ctx) => {
    try {
      return decodeURIComponent(encoded)
    } catch {
      ctx.addIssue('Malformed slug')
      return z.NEVER
    }
  })
  .pipe(z.string().max(255).regex(SLUG_FORMAT))

/** Content (CMS) page: slug, breadcrumb, page title, visibility, optional parent, and components. */
export const ContentPageResponseSchema = PageResponseSchema.extend({
  slug: z.string(),
  /**
   * Slug per locale (e.g. { 'en-US': 'about-us', 'de-DE': 'ueber-uns' }) for correct hreflang/canonical.
   * When set, use for alternates; otherwise fall back to single slug for all locales.
   */
  slugByLocale: z.record(z.string(), z.string()).optional(),
  pageTitle: z.string().optional(),
  pageTitleVisibility: z.enum(['visible', 'srOnly']).optional(),
  /** Parent page slug for breadcrumb/hierarchy; resolved from the CMS's parent page link. */
  parentPageSlug: z.string().optional(),
  components: z.array(TeaserResponseSchema).default([]),
})

export type ContentPageResponse = z.infer<typeof ContentPageResponseSchema>

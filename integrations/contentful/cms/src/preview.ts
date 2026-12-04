import type { CmsPreview } from '@core/integration-kit'

/**
 * Contentful's preview (`./preview`, server only): the space's preview URL is
 * `<shop>/api/draft?secret=<NEXT_DRAFT_MODE_SECRET>&slug={entry.fields.slug}&locale={locale}`, shown in the
 * Contentful web app's iframe.
 */
export const preview: CmsPreview = {
  origins: ['https://app.contentful.com'],
}

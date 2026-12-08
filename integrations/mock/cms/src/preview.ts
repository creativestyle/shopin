import type { CmsPreviewEntry } from '@core/integration-kit'

/**
 * The mock CMS's preview (`./preview`, server only), so draft links work without a CMS account:
 * `<shop>/api/draft?secret=<NEXT_DRAFT_MODE_SECRET>&slug=<slug>&locale=<locale>`. MOCK_CMS_PREVIEW_ORIGINS
 * (comma-separated) names the origins that may frame it.
 */
export const preview: CmsPreviewEntry = (env) => ({
  origins: (env.MOCK_CMS_PREVIEW_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
})

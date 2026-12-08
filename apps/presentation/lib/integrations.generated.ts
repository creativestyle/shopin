// Written by npm run setup from config/shop/shopin.config.ts. Change the config and run setup instead.
import 'server-only'
import type { CmsPreview } from '@core/integration-kit'
import { preview } from '@integrations/mock-cms/preview'

// Only the variables the CMS declares (its descriptor's env and optionalEnv)
export const cmsPreview: CmsPreview = preview({
  MOCK_CMS_PREVIEW_ORIGINS: process.env.MOCK_CMS_PREVIEW_ORIGINS,
})
export { PaymentPage } from '@integrations/mock-psp/page'

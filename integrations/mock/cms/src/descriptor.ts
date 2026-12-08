import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'cms',
  name: 'Mock content',
  description:
    'Sample home and content pages, header and footer. No account needed.',
  env: [],
  optionalEnv: ['MOCK_CMS_PREVIEW_ORIGINS'],
  options: {},
})

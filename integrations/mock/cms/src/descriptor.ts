import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'cms',
  name: 'Mock content',
  description:
    'Sample home and content pages, header, footer and product media. No account needed.',
  mock: true,
  env: [],
  optionalEnv: ['MOCK_CMS_PREVIEW_ORIGINS'],
  options: {},
})

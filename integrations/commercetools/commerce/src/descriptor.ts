import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'commerce',
  name: 'commercetools',
  description:
    'Catalog, cart, checkout, customers and orders from a commercetools project.',
  env: [
    'COMMERCETOOLS_PROJECT_KEY',
    'COMMERCETOOLS_CLIENT_ID',
    'COMMERCETOOLS_CLIENT_SECRET',
    'COMMERCETOOLS_API_URL',
    'COMMERCETOOLS_AUTH_URL',
  ],
  optionalEnv: ['COMMERCETOOLS_STORE_KEYS'],
  options: {},
})

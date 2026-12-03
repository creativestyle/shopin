import { defineIntegration } from '@core/integration-kit'

/** The token the commerce port is provided under. */
export const PORT = 'COMMERCETOOLS_SERVICE_PROVIDER'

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
    'COMMERCETOOLS_STORE_KEYS',
  ],
  options: {
    storeKeys: {
      description:
        "The commercetools Store per language, e.g. { 'en-US': 'us-store' }. A language left out takes its key from COMMERCETOOLS_STORE_KEYS.",
    },
  },
})

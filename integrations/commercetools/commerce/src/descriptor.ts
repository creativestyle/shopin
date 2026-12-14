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
  ],
  optionalEnv: ['COMMERCETOOLS_STORE_KEYS'],
  options: {
    storeKeys: {
      description:
        "The commercetools Store per language, e.g. { 'en-US': 'us-store' }. Every language needs one, from here or COMMERCETOOLS_STORE_KEYS.",
      required: true,
      env: 'COMMERCETOOLS_STORE_KEYS',
    },
  },
  // The demo project's stores
  demo: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
})

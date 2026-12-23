import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'commerce',
  name: 'Mock',
  description:
    'Sample catalog, cart, customers and orders kept in BFF memory. No account needed.',
  mock: true,
  env: [],
  optionalEnv: ['MOCK_COMMERCE_TEST_HOOKS'],
  options: {},
})

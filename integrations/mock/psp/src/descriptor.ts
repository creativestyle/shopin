import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'psp',
  name: 'Mock payment',
  description:
    'A demo payment page that lets you approve or decline the payment. No account needed.',
  env: [],
  optionalEnv: ['FRONTEND_URL', 'MOCK_PSP_TEST_HOOKS'],
  options: {},
})

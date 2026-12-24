import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'psp',
  name: 'Mock payment',
  description:
    'A demo payment page that lets you approve or decline the payment. No account needed.',
  mock: true,
  env: [],
  optionalEnv: ['FRONTEND_URL'],
  options: {},
})

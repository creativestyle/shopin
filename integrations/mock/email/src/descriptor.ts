import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'email',
  name: 'Mock email',
  description:
    'Sends nothing: messages and list subscriptions are kept in BFF memory. No account needed.',
  mock: true,
  env: [],
  options: {},
})

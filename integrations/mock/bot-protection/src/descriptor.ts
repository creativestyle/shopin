import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'bot-protection',
  name: 'Mock bot protection',
  description:
    'Shows no challenge and stops no bot: a request without a token passes. No account needed.',
  mock: true,
  env: [],
  options: {},
})

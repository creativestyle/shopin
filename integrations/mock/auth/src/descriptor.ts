import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'auth',
  name: 'Mock sign-in',
  description:
    'Sign-in, sign-up and password reset with accounts kept in BFF memory. No account needed.',
  mock: true,
  env: [],
  optionalEnv: ['MOCK_AUTH_TEST_INBOX', 'MOCK_AUTH_TEST_PROVIDER'],
  options: {},
  // the mock's own sign-in: its customers and guest sessions live in the mock commerce
  requires: { commerce: 'mock' },
})

import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'auth',
  name: 'commercetools',
  description:
    "Sign-in, sign-up and password reset with commercetools' own customer accounts.",
  env: [
    'COMMERCETOOLS_PROJECT_KEY',
    'COMMERCETOOLS_CLIENT_ID',
    'COMMERCETOOLS_CLIENT_SECRET',
    'COMMERCETOOLS_API_URL',
    'COMMERCETOOLS_AUTH_URL',
  ],
  secrets: ['COMMERCETOOLS_CLIENT_SECRET'],
  options: {},
  // commercetools' own sign-in: its customers live in the commercetools project
  requires: { commerce: 'commercetools' },
})

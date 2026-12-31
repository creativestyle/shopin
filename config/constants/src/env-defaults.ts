/**
 * What the code uses when a variable is unset or empty. The code reads its fallback from here, and
 * scripts/env-example.test.mjs compares .env.example with it. An integration's option has its default in the descriptor.
 */
export const ENV_DEFAULTS = {
  BFF_ERROR_DETAILS: 'false',
  BFF_RATE_LIMIT_ENABLED: 'false',
  /** The mock payment provider's only: CORS and the storefront have no default. */
  FRONTEND_URL: 'http://localhost:3000',
  LOG_LEVEL: 'info',
  LOG_PRETTY_PRINT: 'false',
  MAINTENANCE_RETRY_AFTER: '3600',
  MOCK_AUTH_TEST_INBOX: 'false',
  MOCK_COMMERCE_TEST_HOOKS: 'false',
} as const

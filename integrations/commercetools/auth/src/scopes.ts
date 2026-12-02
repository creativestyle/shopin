import { CUSTOMER_TOKEN_SCOPES } from '@integrations/commercetools-core'

function buildScopes(projectKey: string): string {
  return CUSTOMER_TOKEN_SCOPES.map((scope) => `${scope}:${projectKey}`).join(
    ' '
  )
}

/**
 * Creates scope for anonymous sessions (guest users).
 * Scopes are project-wide; the in-store endpoint constrains the token to the store.
 */
export const createAnonymousSessionScope = (projectKey: string): string =>
  buildScopes(projectKey)

/**
 * Creates scope for logged-in customers.
 * Scopes are project-wide; the in-store endpoint constrains the token to the store.
 */
export const createCustomerScope = (projectKey: string): string =>
  buildScopes(projectKey)

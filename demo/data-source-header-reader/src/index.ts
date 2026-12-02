import { INTEGRATIONS_HEADER } from '@config/constants'

/**
 * Demo only: the visitor's choice of integrations as the storefront's proxy sends it. The BFF checks it against
 * what is installed and the pairings, and uses the config's defaults for anything else.
 */
export function readSelection(request: {
  headers: Record<string, unknown>
}): string | undefined {
  const value = request.headers[INTEGRATIONS_HEADER.toLowerCase()]
  return typeof value === 'string' ? value : undefined
}

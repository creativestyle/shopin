import { BOT_PROTECTION_TOKEN_HEADER_NAME } from './auth'
import { INTEGRATIONS_HEADER } from './data-source'
import { SYNTHETIC_TRAFFIC_HEADER } from './synthetic-traffic'

/**
 * CORS configuration constants
 */
export const DEFAULT_CORS_METHODS = [
  'GET',
  'POST',
  'PUT',
  'DELETE',
  'PATCH',
  'OPTIONS',
] as const

export const DEFAULT_CORS_HEADERS = [
  'Content-Type',
  'Authorization',
  'Accept-Language',
  // a demo visitor's selection (the storefront's variant dimension)
  INTEGRATIONS_HEADER,
  'X-CSRF-Token',
  'x-correlation-id',
  'x-next-draft-mode',
  SYNTHETIC_TRAFFIC_HEADER,
  BOT_PROTECTION_TOKEN_HEADER_NAME,
] as const

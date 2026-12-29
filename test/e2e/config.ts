/** Shared port/URL constants for the e2e harness.
 *  APP_PORT uses 3100 (not 3000) so the e2e server never conflicts with a
 *  co-running `next dev` or `next start` on the default dev port. */
import {
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from '@config/constants'

export const APP_PORT = 3100
export const MOCK_BFF_PORT = 3001
export const FAKE_CMS_PORT = 3002

export const APP_BASE = `http://localhost:${APP_PORT}`
/** The platform storefront answers on this host too, as the second site of its SITE_URLS (.env.e2e). */
export const SECOND_APP_BASE = `http://127.0.0.1:${APP_PORT}`
export const MOCK_BFF_BASE = `http://localhost:${MOCK_BFF_PORT}`
export const FAKE_CMS_BASE = `http://localhost:${FAKE_CMS_PORT}`

/** Journey stack: storefront → fault proxy → real BFF (see stack/start-stack.ts). */
export const JOURNEY_APP_PORT = 3200
export const FAULT_PROXY_PORT = 4100
export const BFF_PORT = 4101

/** The only two URLs journey specs read; set both to run against a deployed stack. */
export const STOREFRONT_URL =
  process.env.E2E_STOREFRONT_URL ?? `http://localhost:${JOURNEY_APP_PORT}`
export const BFF_URL =
  process.env.E2E_BFF_URL ?? `http://localhost:${FAULT_PROXY_PORT}/bff`
/** The journey storefront answers on this host too, as the second site of its SITE_URLS (stack/start-stack.ts). */
export const SECOND_SITE_URL = `http://127.0.0.1:${JOURNEY_APP_PORT}`
export const USES_EXTERNAL_STACK = Boolean(
  process.env.E2E_STOREFRONT_URL && process.env.E2E_BFF_URL
)

/** Every journey and smoke request is synthetic traffic: tagged in logs and spans, kept out of analytics. */
export const SYNTHETIC_TRAFFIC_HEADERS = {
  [SYNTHETIC_TRAFFIC_HEADER]: SYNTHETIC_TRAFFIC_VALUE,
}

/** A second platform storefront, started in maintenance mode (MAINTENANCE_MODE is read at start). */
export const MAINTENANCE_APP_PORT = 3300
export const MAINTENANCE_APP_BASE = `http://localhost:${MAINTENANCE_APP_PORT}`
export const E2E_MAINTENANCE_BYPASS_SECRET =
  'e2e-maintenance-bypass-do-not-use-in-prod'

/** A storefront whose cached reads are all stale, started by its own test (helpers/stale-storefront.ts). */
export const STALE_APP_PORT = 3400

/** The draft secret used in .env.e2e and minted in test helpers. */
export const E2E_DRAFT_SECRET = 'e2e-test-secret-do-not-use-in-prod'

/** The storefront revalidation secret in .env.e2e, given to the journey stack's BFF too. */
export const E2E_REVALIDATE_SECRET = 'e2e-revalidate-secret-do-not-use-in-prod'

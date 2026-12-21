/**
 * Synthetic traffic (uptime probes, E2E runs, load tests). The marker only tags log lines and spans and keeps the
 * browser out of the analytics data layer; it is read nowhere that grants anything or decides about an order.
 */

/** Request header a synthetic client sends; only the exact value `SYNTHETIC_TRAFFIC_VALUE` marks a request. */
export const SYNTHETIC_TRAFFIC_HEADER = 'x-synthetic-traffic'

export const SYNTHETIC_TRAFFIC_VALUE = '1'

/** Session cookie the storefront sets on a marked page request, so the browser can tell (it cannot read headers). */
export const SYNTHETIC_TRAFFIC_COOKIE = 'synthetic_traffic'

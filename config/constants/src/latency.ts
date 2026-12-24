/**
 * A request that takes longer counts as slow in the error rate, in the BFF and the storefront. 800 ms is web.dev's
 * good time to first byte (https://web.dev/articles/ttfb); the whole response is measured, which is stricter.
 */
export const LATENCY_LIMIT_MS = 800

/**
 * Runs once before the server takes requests. Under `next start` Next only logs an error thrown here and keeps
 * serving, so an invalid SITE_URLS (or FRONTEND_URL without it) or a maintenance value the proxy cannot read exits
 * the process itself, naming the variable, instead of failing every page.
 *
 * Next.js emits its own spans once a tracer provider is registered; this registers one only when an OTLP endpoint
 * is configured (OTEL_EXPORTER_OTLP_ENDPOINT), so by default nothing leaves the process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { BFF_WRITE_TIMEOUT_MS } = await import('@/lib/bff/core/bff-fetch')
    limitFetch(BFF_WRITE_TIMEOUT_MS + 5_000)
    const { getSiteUrls } = await import('@/lib/site-url')
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    try {
      getSiteUrls()
      createMaintenance(process.env, isSiteHttps())
    } catch (error) {
      const { logger } = await import('@/lib/logger')
      logger.fatal(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
    const { startTracing } = await import('@core/logger-config/tracing')
    const shutdownTracing = startTracing('shopin-storefront')
    if (shutdownTracing) {
      // Best effort: `next start`'s own SIGTERM handler exits once the server closed, so the flush races that exit
      // and spans of requests still running then are lost
      process.once('SIGTERM', () => void shutdownTracing())
    }
  }
}

/**
 * Ends every fetch of this server at `ms`. Next refreshes a stale cached read in the background without the caller's
 * signal, so no timeout of ours reaches that call. Works only because Next runs `register` before it patches `fetch`
 * and so sends through this one. Longer than the write timeout: bffFetch must give up first, since only its error is
 * read as an unreachable BFF.
 */
function limitFetch(ms: number) {
  const nativeFetch = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const limit = AbortSignal.timeout(ms)
    const own =
      init?.signal ?? (input instanceof Request ? input.signal : undefined)
    // In the options: Node holds a signal that is only on a Request weakly
    const signal = own ? AbortSignal.any([own, limit]) : limit
    return nativeFetch(input, { ...init, signal })
  }
}

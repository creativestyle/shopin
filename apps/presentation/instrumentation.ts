/**
 * Runs once before the server takes requests. Under `next start` Next only logs an error thrown here and keeps
 * serving, so an invalid SITE_URLS (or FRONTEND_URL without it), a BFF_INTERNAL_SECRET no header can carry or a
 * maintenance value the proxy cannot read exits the process itself, naming the variable, instead of failing every page.
 *
 * Next.js emits its own spans once a tracer provider is registered; this registers one only when an OTLP endpoint
 * is configured (OTEL_EXPORTER_OTLP_ENDPOINT), so by default nothing leaves the process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getSiteUrls } = await import('@/lib/site-url')
    const { readInternalSecret } =
      await import('@/lib/bff/core/internal-secret')
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    try {
      getSiteUrls()
      readInternalSecret()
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

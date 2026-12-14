/**
 * Runs once before the server takes requests: a throw here stops `next start` (exit 1), so a maintenance value
 * the proxy cannot read fails the start, naming the variable, instead of every page.
 *
 * Next.js emits its own spans once a tracer provider is registered; this registers one only when an OTLP endpoint
 * is configured (OTEL_EXPORTER_OTLP_ENDPOINT), so by default nothing leaves the process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    createMaintenance(process.env, isSiteHttps())
    const { startTracing } = await import('@core/logger-config/tracing')
    startTracing('shopin-storefront')
  }
}

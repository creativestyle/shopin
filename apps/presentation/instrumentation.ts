// Next.js emits its own spans once a tracer provider is registered; this registers one only when an OTLP endpoint
// is configured (OTEL_EXPORTER_OTLP_ENDPOINT), so by default nothing leaves the process.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startTracing } = await import('@core/logger-config/tracing')
    startTracing('shopin-storefront')
  }
}

// Loaded in main.ts right after the process error handlers, before Nest: the HTTP instrumentation must patch `http` before Express loads it.
// The root .env first, so OTEL_EXPORTER_OTLP_ENDPOINT set there starts tracing.
import './shop/shop-env'
import type { Request } from 'express'
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http'
import { startTracing } from '@core/logger-config/tracing'

// One server span per request, only when an OTLP endpoint is configured; startTracing marks a marked request's spans
/** Exports the spans still queued; AppModule calls it on shutdown. Undefined when tracing is off. */
export const shutdownTracing = startTracing('shopin-bff')
if (shutdownTracing) {
  new HttpInstrumentation({
    // The matched pattern (`/bff/product/:slug`): the instrumentation knows only the path. An error here is ignored
    applyCustomAttributesOnSpan: (span, request) => {
      const { baseUrl, route } = request as Partial<Request>
      if (typeof route?.path === 'string') {
        span.setAttribute('http.route', `${baseUrl}${route.path}`)
      }
    },
  })
}

// Loaded before anything else in main.ts: the HTTP instrumentation must patch `http` before Express loads it.
// The root .env first, so OTEL_EXPORTER_OTLP_ENDPOINT set there starts tracing.
import './shop/shop-env'
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http'
import { startTracing } from '@core/logger-config/tracing'
import {
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from '@config/constants'

// One server span per request, only when an OTLP endpoint is configured; a marked request's span carries `synthetic`
if (startTracing('shopin-bff')) {
  new HttpInstrumentation({
    requestHook: (span, request) => {
      if (
        'headers' in request &&
        request.headers[SYNTHETIC_TRAFFIC_HEADER] === SYNTHETIC_TRAFFIC_VALUE
      ) {
        span.setAttribute('synthetic', true)
      }
    },
  })
}

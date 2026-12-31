import { subscribe } from 'node:diagnostics_channel'
import {
  context,
  createContextKey,
  SpanStatusCode,
  trace,
  type Span,
} from '@opentelemetry/api'
import { scrubLog } from '@core/logger-config'
import { isTracingConfigured } from '@core/logger-config/tracing'
import { throughMethods, wrapPort } from './port-errors'

const PORT_SPAN = createContextKey('port span')
const STATUS = 'http.response.status_code'

/** The platform's failures as an event, so one that a retry got past stays visible; the last status on the span. */
function recordAnswer(span: Span, status: number): void {
  span.setAttribute(STATUS, status)
  if (status === 429 || status >= 500) {
    span.addEvent('platform failure', { [STATUS]: status })
  }
}

/** Only the error's name and the platform's status: its message can carry the platform's data. */
function recordFailure(span: Span, error: unknown): void {
  const source = (error as { cause?: unknown } | null)?.cause ?? error
  const { status } = Object(scrubLog({ error: source }).error)
  if (source !== error && typeof status === 'number') {
    span.setAttribute(STATUS, status)
  }
  span.setAttribute('error.type', error instanceof Error ? error.name : 'Error')
  span.setStatus({ code: SpanStatusCode.ERROR })
}

/** One span per call of a service's method, named by category, integration and method. The call's answer is untouched. */
function traceServices<S extends object>(
  services: S,
  category: string,
  integration: string
): S {
  return throughMethods(services, (call, method) => {
    const span = trace
      .getTracer('shopin-bff')
      .startSpan(`${category} ${integration} ${method}`, {
        attributes: {
          'shopin.category': category,
          'shopin.integration': integration,
        },
      })
    const active = trace
      .setSpan(context.active(), span)
      .setValue(PORT_SPAN, span)
    const failed = (error: unknown) => {
      try {
        recordFailure(span, error)
      } catch {
        // The caller gets the call's own error, even one that cannot be read
      }
      span.end()
      throw error
    }
    try {
      const result = context.with(active, call)
      if (typeof (result as PromiseLike<unknown> | null)?.then !== 'function') {
        span.end()
        return result
      }
      return (result as PromiseLike<unknown>).then((value) => {
        span.end()
        return value
      }, failed)
    } catch (error) {
      return failed(error)
    }
  }) as S
}

/** The port with every service method traced; the port itself while tracing is off. */
export const tracePort = <P extends object>(
  port: P,
  category: string,
  integration: string
): P =>
  tracing
    ? wrapPort(port, (services) =>
        traceServices(services, category, integration)
      )
    : port

/** `tracePort` for a shop's own category, whose port has its methods directly. */
export const traceOwnPort = <P>(
  port: P,
  category: string,
  integration: string
): P => (tracing ? traceServices({ port }, category, integration).port : port)

type Exchange = { request: object; response: { statusCode: number } }

/** Puts each platform answer's status on the port span its request was sent under: `fetch` and `node:http(s)`. */
function watchAnswers(): void {
  const spans = new WeakMap<object, Span>()
  const sent = (message: unknown) => {
    const span = context.active().getValue(PORT_SPAN)
    if (span) {
      spans.set((message as Exchange).request, span as Span)
    }
  }
  const answered = (message: unknown) => {
    const { request, response } = message as Exchange
    const span = spans.get(request)
    // The call may have failed, and its span ended, before this answer
    if (span?.isRecording()) {
      recordAnswer(span, response.statusCode)
    }
  }
  subscribe('undici:request:create', sent)
  subscribe('undici:request:headers', answered)
  subscribe('http.client.request.start', sent)
  subscribe('http.client.response.finish', answered)
}

// Fixed at start, like the exporter
const tracing = isTracingConfigured()
if (tracing) {
  watchAnswers()
}

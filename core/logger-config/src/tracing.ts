import {
  context,
  createContextKey,
  diag,
  DiagConsoleLogger,
  DiagLogLevel,
  propagation,
  trace,
  type TextMapPropagator,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  CompositePropagator,
  W3CTraceContextPropagator,
} from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  TracerProvider,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import {
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from "@config/constants";

// Like the request log (path only): no query string, which can carry tokens and secrets, and no client data
const URL_ATTRIBUTES = [
  "http.target",
  "http.url",
  "url.full",
  "next.span_name",
];
const DROPPED_ATTRIBUTES = [
  "url.query",
  "client.address",
  "network.peer.address",
  "net.peer.ip",
  "http.client_ip",
  "user_agent.original",
  "http.user_agent",
];

/** Strips query strings and client data from every span before any exporter sees it. */
export const redactSpans: SpanProcessor = {
  onStart: () => {},
  onEnding: (span) => {
    // Next names a fetch span `fetch GET <full URL>` and copies the name into next.span_name
    span.updateName(span.name.split("?")[0] ?? span.name);
    const attributes = span.attributes as Record<string, unknown>;
    for (const key of URL_ATTRIBUTES) {
      const value = attributes[key];
      if (typeof value === "string") {
        attributes[key] = value.split("?")[0];
      }
    }
    for (const key of DROPPED_ATTRIBUTES) {
      delete attributes[key];
    }
  },
  onEnd: () => {},
  forceFlush: async () => {},
  shutdown: async () => {},
};

const SYNTHETIC = createContextKey("synthetic traffic");

/** Reads the synthetic-traffic marker from an incoming request's headers into the request's context. */
export const syntheticTrafficPropagator: TextMapPropagator = {
  inject: () => {},
  extract: (ctx, carrier, getter) =>
    getter.get(carrier, SYNTHETIC_TRAFFIC_HEADER) === SYNTHETIC_TRAFFIC_VALUE
      ? ctx.setValue(SYNTHETIC, true)
      : ctx,
  fields: () => [],
};

/** Marks every span started in a marked request's context (server, render, fetch spans), not just one. */
export const markSyntheticSpans: SpanProcessor = {
  onStart: (span, parentContext) => {
    if (parentContext.getValue(SYNTHETIC)) {
      span.setAttribute("synthetic", true);
    }
  },
  onEnd: () => {},
  forceFlush: async () => {},
  shutdown: async () => {},
};

/** Whether an OTLP endpoint is configured; an empty value (as `.env.example` ships it) counts as unset. */
export function isTracingConfigured(env = process.env): boolean {
  return Boolean(
    env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() ||
    env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim(),
  );
}

/**
 * Registers a tracer provider that exports spans over OTLP/HTTP (endpoint, headers and timeout from the standard
 * `OTEL_EXPORTER_OTLP_*` variables), only when an endpoint is configured. Otherwise it registers nothing: the
 * OpenTelemetry API stays a no-op and nothing leaves the process. Returns whether tracing started.
 */
export function startTracing(serviceName: string): boolean {
  if (!isTracingConfigured()) {
    return false;
  }
  // A wrong endpoint or a refused export shows as a warning instead of nothing
  diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  // Next.js and the HTTP instrumentation extract each incoming request's headers with this propagator
  propagation.setGlobalPropagator(
    new CompositePropagator({
      propagators: [
        new W3CTraceContextPropagator(),
        syntheticTrafficPropagator,
      ],
    }),
  );
  trace.setGlobalTracerProvider(
    new TracerProvider({
      // An incoming traceparent links the trace but never switches recording off
      sampler: new AlwaysOnSampler(),
      resource: resourceFromAttributes({
        "service.name": process.env.OTEL_SERVICE_NAME?.trim() || serviceName,
      }),
      spanProcessors: [
        markSyntheticSpans,
        redactSpans,
        new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }),
      ],
    }),
  );
  return true;
}

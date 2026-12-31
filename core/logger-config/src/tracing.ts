import { randomUUID } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  type Attributes,
  context,
  createContextKey,
  diag,
  DiagLogLevel,
  type DiagLogger,
  type Meter,
  propagation,
  trace,
  type TextMapPropagator,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  CompositePropagator,
  W3CTraceContextPropagator,
} from "@opentelemetry/core";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import {
  resourceFromAttributes,
  type Resource,
} from "@opentelemetry/resources";
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  TracerProvider,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import pino, { type DestinationStream } from "pino";
import {
  LATENCY_LIMIT_MS,
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from "@config/constants";
import { createGcpFormatters, createTimestamp, getLogLevel } from "./helpers";
import { setDegradedMarker, type RequestRecord } from "./request-record";
import { observeSaturation } from "./saturation";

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

const RECORD = createContextKey("request record");
// The convention's buckets for http.server.request.duration, in seconds
const DURATION_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

/** A failure while measuring costs the measurement, never the request: Node would end the process with it. */
const guarded =
  <T>(measure: (value: T) => void) =>
  (value: T) => {
    try {
      measure(value);
    } catch (error) {
      diag.warn("measuring a request failed", (error as Error)?.name);
    }
  };

/** One finished request's metric attributes: no path, query or client data. */
export function requestAttributes(
  record: Pick<RequestRecord, "route" | "degraded">,
  request: { method?: string; https?: boolean; status?: number },
  seconds: number,
): Attributes {
  const { status } = request;
  const failed = status !== undefined && status >= 500;
  return {
    "http.request.method": request.method ?? "_OTHER",
    "url.scheme": request.https ? "https" : "http",
    ...(status !== undefined && { "http.response.status_code": status }),
    ...(record.route && { "http.route": record.route }),
    ...(failed && { "error.type": String(status) }),
    // The error rate counts everything but `ok`
    "shopin.outcome": failed
      ? "error"
      : record.degraded
        ? "degraded"
        : seconds * 1000 > LATENCY_LIMIT_MS
          ? "slow"
          : "ok",
  };
}

/**
 * Records `http.server.request.duration` once per request the server receives, from Node's own channel: Next's spans
 * show a page twice (proxy, render) and a proxy's redirect as 200. The spans give only the route: `propagator` finds
 * the request by its headers object, `processor` reads the route from its spans. Marked synthetic traffic and
 * Next's static files are left out: many fast files per page would hide failing pages.
 */
export function recordRequests(meter: Meter) {
  const duration = meter.createHistogram("http.server.request.duration", {
    description: "Duration of HTTP server requests.",
    unit: "s",
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
  const byHeaders = new WeakMap<object, RequestRecord>();
  const bySpan = new WeakMap<object, RequestRecord>();

  const onRequest = guarded((message: unknown) => {
    const { request, response } = message as {
      request: IncomingMessage;
      response: ServerResponse;
    };
    if (
      request.headers[SYNTHETIC_TRAFFIC_HEADER] === SYNTHETIC_TRAFFIC_VALUE ||
      request.url?.startsWith("/_next/static/")
    ) {
      return;
    }
    const record: RequestRecord = { startedAt: performance.now() };
    byHeaders.set(request.headers, record);
    const https = "encrypted" in request.socket;
    response.once("close", () => {
      const seconds = (performance.now() - record.startedAt) / 1000;
      // The request's span ends in this same event, or just after it in Next: read its route afterwards
      setImmediate(
        guarded(() =>
          duration.record(
            seconds,
            requestAttributes(
              record,
              {
                method: request.method,
                https,
                // A client that left before the answer got no status
                status: response.headersSent ? response.statusCode : undefined,
              },
              seconds,
            ),
          ),
        ),
      );
    });
  });
  subscribe("http.server.request.start", onRequest);
  setDegradedMarker(() => {
    const record = context.active().getValue(RECORD) as
      | RequestRecord
      | undefined;
    if (record) {
      record.degraded = true;
    }
  });

  const propagator: TextMapPropagator = {
    inject: () => {},
    extract: (ctx, carrier) => {
      const record = byHeaders.get(carrier as object);
      return record ? ctx.setValue(RECORD, record) : ctx;
    },
    fields: () => [],
  };
  const processor: SpanProcessor = {
    onStart: (span, parentContext) => {
      const record = parentContext.getValue(RECORD);
      if (record) {
        bySpan.set(span, record as RequestRecord);
      }
    },
    onEnd: (span) => {
      const route = span.attributes["http.route"];
      const record = bySpan.get(span);
      if (record && typeof route === "string") {
        record.route = route;
      }
    },
    forceFlush: async () => {},
    shutdown: async () => {},
  };
  return {
    propagator,
    processor,
    stop: () => {
      unsubscribe("http.server.request.start", onRequest);
      setDegradedMarker(undefined);
    },
  };
}

/** Whether an OTLP endpoint for traces is configured; an empty value (as `.env.example` ships it) counts as unset. */
export function isTracingConfigured(env = process.env): boolean {
  return Boolean(
    env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() ||
    env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim(),
  );
}

/** Whether metrics are exported: the general endpoint or the metrics one is set, and `OTEL_METRICS_EXPORTER` is not `none`. */
export function isMetricsConfigured(env = process.env): boolean {
  return Boolean(
    env.OTEL_METRICS_EXPORTER?.trim() !== "none" &&
    (env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() ||
      env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT?.trim()),
  );
}

/** JSON log lines like the apps' own, within LOG_LEVEL. */
const jsonLogger = (serviceName: string, destination?: DestinationStream) =>
  pino(
    {
      name: serviceName,
      level: getLogLevel(),
      formatters: createGcpFormatters(serviceName),
      timestamp: createTimestamp,
    },
    destination,
  );

/** OpenTelemetry's warnings and errors as JSON log lines; the lower levels are dropped. */
export function diagLogger(
  serviceName: string,
  destination?: DestinationStream,
): DiagLogger {
  const log = jsonLogger(serviceName, destination);
  const ignore = () => {};
  return {
    error: (message, ...args) => log.error({ args: args.map(String) }, message),
    warn: (message, ...args) => log.warn({ args: args.map(String) }, message),
    info: ignore,
    debug: ignore,
    verbose: ignore,
  };
}

/** The request metrics and this instance's saturation, exported over OTLP/HTTP every minute. */
function startMetrics(serviceName: string, resource: Resource) {
  const provider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() }),
    ],
  });
  const meter = provider.getMeter("shopin");
  const requests = recordRequests(meter);
  observeSaturation(meter, jsonLogger(serviceName));
  return {
    ...requests,
    // The last export runs before the readers stop
    shutdown: () => provider.shutdown().finally(requests.stop),
  };
}

/**
 * Registers a tracer provider that exports spans, and starts the metrics, over OTLP/HTTP (endpoint, headers and
 * timeout from the standard `OTEL_EXPORTER_OTLP_*` variables), each only when its endpoint is configured. Without one
 * it registers nothing: the OpenTelemetry API stays a no-op and nothing leaves the process. Returns the shutdown,
 * which exports what is still queued (undefined when both are off).
 */
export function startTracing(
  serviceName: string,
): (() => Promise<void>) | undefined {
  const tracing = isTracingConfigured();
  if (!tracing && !isMetricsConfigured()) {
    return undefined;
  }
  // A wrong endpoint or a refused export shows as a warning instead of nothing
  diag.setLogger(diagLogger(serviceName), DiagLogLevel.WARN);
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  const resource = resourceFromAttributes({
    "service.name": process.env.OTEL_SERVICE_NAME?.trim() || serviceName,
    // Keeps the metrics of two instances apart
    "service.instance.id": randomUUID(),
  });
  const metrics = isMetricsConfigured()
    ? startMetrics(serviceName, resource)
    : undefined;
  // Next.js and the HTTP instrumentation extract each incoming request's headers with this propagator
  propagation.setGlobalPropagator(
    new CompositePropagator({
      propagators: [
        new W3CTraceContextPropagator(),
        syntheticTrafficPropagator,
        ...(metrics ? [metrics.propagator] : []),
      ],
    }),
  );
  const provider = new TracerProvider({
    // An incoming traceparent links the trace but never switches recording off
    sampler: new AlwaysOnSampler(),
    resource,
    spanProcessors: [
      markSyntheticSpans,
      redactSpans,
      ...(metrics ? [metrics.processor] : []),
      // Metrics alone still need the spans, for the routes
      ...(tracing
        ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })]
        : []),
    ],
  });
  trace.setGlobalTracerProvider(provider);
  // A collector that is down at shutdown costs what is queued, not the process's normal exit
  return async () => {
    for (const result of await Promise.allSettled([
      provider.shutdown(),
      metrics?.shutdown(),
    ])) {
      if (result.status === "rejected") {
        diag.warn("exporting at shutdown failed", result.reason);
      }
    }
  };
}

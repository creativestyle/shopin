// Tracing starts only with an OTLP endpoint (else nothing is registered or exported), and spans leave redacted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  context,
  defaultTextMapGetter,
  diag,
  DiagLogLevel,
  propagation,
  ROOT_CONTEXT,
  trace,
} from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  diagLogger,
  isTracingConfigured,
  markSyntheticSpans,
  redactSpans,
  startTracing,
  syntheticTrafficPropagator,
} from "../dist/tracing.js";

for (const [name, env] of [
  ["unset", {}],
  ["empty, as .env.example ships it", { OTEL_EXPORTER_OTLP_ENDPOINT: "" }],
  ["blank", { OTEL_EXPORTER_OTLP_ENDPOINT: "  " }],
]) {
  test(`an endpoint ${name} leaves tracing off`, () => {
    assert.equal(isTracingConfigured(env), false);
  });
}

for (const variable of [
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
]) {
  test(`${variable} turns tracing on`, () => {
    assert.equal(
      isTracingConfigured({ [variable]: "http://127.0.0.1:4318" }),
      true,
    );
  });
}

test("startTracing registers nothing without an endpoint", () => {
  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  delete process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;

  assert.equal(startTracing("test"), undefined);
  const span = trace.getTracer("test").startSpan("probe");
  assert.equal(span.isRecording(), false);
  span.end();
});

test("startTracing marks the spans of a request with the synthetic-traffic header", async (t) => {
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://127.0.0.1:9";
  t.after(async () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    await trace.getTracerProvider().getDelegate().shutdown();
    trace.disable();
    propagation.disable();
    context.disable();
    diag.disable();
  });

  assert.equal(typeof startTracing("test"), "function");
  // Spans are left open, so nothing is queued for export
  for (const [headers, synthetic] of [
    [{ "x-synthetic-traffic": "1" }, true],
    [{}, undefined],
  ]) {
    const span = trace
      .getTracer("test")
      .startSpan("GET", {}, propagation.extract(ROOT_CONTEXT, headers));
    assert.equal(span.attributes.synthetic, synthetic);
  }
});

test("spans leave without query strings or client data", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [redactSpans, new SimpleSpanProcessor({ exporter })],
  });
  const span = provider.getTracer("test").startSpan("GET", {
    attributes: {
      "http.target": "/api/draft?secret=draft-secret",
      "url.full": "http://bff/bff/cart?code=oauth-code",
      "url.query": "code=oauth-code",
      "client.address": "203.0.113.7",
      "user_agent.original": "probe",
    },
  });
  span.setAttribute("synthetic", true);
  span.end();

  const [exported] = exporter.getFinishedSpans();
  assert.deepEqual(exported.attributes, {
    "http.target": "/api/draft",
    "url.full": "http://bff/bff/cart",
    synthetic: true,
  });
});

test("span names leave without query strings", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [redactSpans, new SimpleSpanProcessor({ exporter })],
  });
  const name = "fetch GET http://bff/x?token=1";
  provider
    .getTracer("test")
    .startSpan(name, { attributes: { "next.span_name": name } })
    .end();

  const [exported] = exporter.getFinishedSpans();
  assert.equal(exported.name, "fetch GET http://bff/x");
  assert.equal(exported.attributes["next.span_name"], "fetch GET http://bff/x");
});

// Next.js extracts each incoming request's headers (base-server handleRequest) and runs the request in that context
for (const [headers, synthetic] of [
  [{ "x-synthetic-traffic": "1" }, true],
  [{ "x-synthetic-traffic": "true" }, undefined],
  [{}, undefined],
]) {
  test(`every span of a request with ${JSON.stringify(headers)} carries synthetic=${synthetic}`, () => {
    const exporter = new InMemorySpanExporter();
    const tracer = new TracerProvider({
      spanProcessors: [
        markSyntheticSpans,
        new SimpleSpanProcessor({ exporter }),
      ],
    }).getTracer("test");
    const requestContext = syntheticTrafficPropagator.extract(
      ROOT_CONTEXT,
      headers,
      defaultTextMapGetter,
    );
    // Next starts the server span in that context and the render (and its fetch spans) under it
    const server = tracer.startSpan("GET", {}, requestContext);
    tracer
      .startSpan("render route", {}, trace.setSpan(requestContext, server))
      .end();
    server.end();

    const spans = exporter.getFinishedSpans();
    assert.equal(spans.length, 2);
    for (const span of spans) {
      assert.equal(span.attributes.synthetic, synthetic, span.name);
    }
  });
}

for (const [level, severity] of [
  ["warn", "WARNING"],
  ["error", "ERROR"],
]) {
  test(`a diag ${level} comes out as one JSON log line at ${severity}`, () => {
    const lines = [];
    diag.setLogger(
      diagLogger("test", { write: (line) => lines.push(line) }),
      DiagLogLevel.INFO,
    );
    diag.info("dropped");
    diag[level]("export failed", new Error("refused"));
    diag.disable();

    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.severity, severity);
    assert.equal(entry.msg, "export failed");
    assert.deepEqual(entry.args, ["Error: refused"]);
  });
}

// 400: the collector refuses the batch, which the exporter does not retry
for (const status of [200, 400]) {
  test(`the shutdown startTracing returns sends a span still queued and resolves (collector answers ${status})`, async (t) => {
    // A stub OTLP/HTTP collector: the names of the spans it received
    const received = [];
    const collector = createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8").on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        for (const { scopeSpans } of JSON.parse(body).resourceSpans ?? []) {
          received.push(
            ...scopeSpans.flatMap((scope) => scope.spans.map((s) => s.name)),
          );
        }
        res.writeHead(status, { "content-type": "application/json" }).end("{}");
      });
    });
    await new Promise((resolve) => collector.listen(0, "127.0.0.1", resolve));
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${collector.address().port}`;
    t.after(() => {
      delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
      trace.disable();
      propagation.disable();
      context.disable();
      diag.disable();
      collector.close();
    });

    const shutdown = startTracing("test");
    // Ended, so queued: the batch would go out only after 5 s
    trace.getTracer("test").startSpan("queued").end();
    // A refused export must not turn the process's normal exit into a crash
    await assert.doesNotReject(shutdown());

    assert.deepEqual(received, ["queued"]);
  });
}

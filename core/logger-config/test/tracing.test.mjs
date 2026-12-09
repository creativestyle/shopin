// Tracing starts only with an OTLP endpoint (else nothing is registered or exported), and spans leave redacted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { trace } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  isTracingConfigured,
  redactSpans,
  startTracing,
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

  assert.equal(startTracing("test"), false);
  const span = trace.getTracer("test").startSpan("probe");
  assert.equal(span.isRecording(), false);
  span.end();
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

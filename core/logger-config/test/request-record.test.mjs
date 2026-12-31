// Request metrics: which outcome a request counts as, what turns each signal on, and that measuring never costs a
// request. Routes, synthetic traffic, log lines and personal data: apps/bff/test/golden-signals.test.mjs.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { channel } from "node:diagnostics_channel";
import { createServer, request as httpRequest } from "node:http";
import { context, diag, propagation, trace } from "@opentelemetry/api";
import { createGcpFormatters } from "../dist/helpers.js";
import { markDegraded } from "../dist/request-record.js";
import {
  isMetricsConfigured,
  recordRequests,
  requestAttributes,
  startTracing,
} from "../dist/tracing.js";

const ENDPOINT = "OTEL_EXPORTER_OTLP_ENDPOINT";
const TRACES = "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT";
const METRICS = "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT";
const EXPORTER = "OTEL_METRICS_EXPORTER";
const started = channel("http.server.request.start");

afterEach(() => {
  for (const name of [ENDPOINT, TRACES, METRICS, EXPORTER]) {
    delete process.env[name];
  }
  for (const api of [trace, propagation, context, diag]) {
    api.disable();
  }
});

for (const [env, on] of [
  [{}, false],
  [{ [ENDPOINT]: " " }, false],
  [{ [TRACES]: "http://c" }, false],
  [{ [ENDPOINT]: "http://c" }, true],
  [{ [METRICS]: "http://c" }, true],
  [{ [ENDPOINT]: "http://c", [EXPORTER]: "none" }, false],
]) {
  test(`metrics are ${on ? "on" : "off"} with ${JSON.stringify(env)}`, () => {
    assert.equal(isMetricsConfigured(env), on);
  });
}

for (const [name, record, status, seconds, outcome] of [
  ["a fast success", {}, 200, 0.8, "ok"],
  ["a 4xx", {}, 404, 0.1, "ok"],
  ["a success over the latency limit", {}, 200, 0.801, "slow"],
  ["a slow fallback", { degraded: true }, 200, 2, "degraded"],
  ["a slow 5xx with fallback", { degraded: true }, 503, 2, "error"],
  ["a client that left early", {}, undefined, 0.1, "ok"],
]) {
  test(`${name} counts as ${outcome}`, () => {
    const attributes = requestAttributes(record, { status }, seconds);
    assert.equal(attributes["shopin.outcome"], outcome);
    assert.equal(
      attributes["error.type"],
      outcome === "error" ? String(status) : undefined,
    );
    assert.equal("http.response.status_code" in attributes, status > 0);
  });
}

const listen = async (t, handler) => {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
};

test("a client that leaves before the answer is recorded without a status", async (t) => {
  const recorded = Promise.withResolvers();
  const { stop } = recordRequests({
    createHistogram: () => ({
      record: (_seconds, attributes) => recorded.resolve(attributes),
    }),
  });
  t.after(stop);
  const shop = await listen(t, () => client.destroy());
  const client = httpRequest(shop).on("error", () => {});
  client.end();

  const attributes = await recorded.promise;
  assert.equal(attributes["http.request.method"], "GET");
  assert.equal("http.response.status_code" in attributes, false);
});

test("pages count, static files don't", { timeout: 5000 }, async (t) => {
  const first = Promise.withResolvers();
  const { stop } = recordRequests({
    createHistogram: () => ({
      record: (_, recorded) => first.resolve(recorded),
    }),
  });
  t.after(stop);
  const shop = await listen(t, (req, res) =>
    res.writeHead(req.url === "/en" ? 404 : 200).end(),
  );
  await fetch(`${shop}/_next/static/chunks/a.js`);
  await fetch(`${shop}/en`);
  assert.equal((await first.promise)["http.response.status_code"], 404);
});

for (const [name, variable, exporter, paths] of [
  ["only the traces endpoint", TRACES, "", ["/v1/traces"]],
  ["OTEL_METRICS_EXPORTER=none", ENDPOINT, "none", ["/v1/traces"]],
  ["only the metrics endpoint", METRICS, "", ["/v1/metrics"]],
  ["the general endpoint", ENDPOINT, "", ["/v1/metrics", "/v1/traces"]],
]) {
  test(`${name} exports to ${paths.join(" and ")} only`, async (t) => {
    const received = new Set();
    const url = await listen(t, (req, res) => {
      received.add(req.url);
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
    // A signal's own endpoint is used as it is, the general one gets the signal's path
    process.env[variable] = variable === ENDPOINT ? url : url + paths[0];
    process.env[EXPORTER] = exporter;
    const shutdown = startTracing("test");
    trace.getTracer("test").startSpan("GET").end();
    await fetch(await listen(t, (req, res) => res.end()));
    await shutdown();

    assert.deepEqual([...received].sort(), paths);
    assert.equal(started.hasSubscribers, false, "stops with the shutdown");
  });
}

test("without an endpoint nothing listens to requests and markDegraded does nothing", () => {
  assert.equal(startTracing("test"), undefined);
  assert.equal(started.hasSubscribers, false);
  assert.doesNotThrow(markDegraded);
  assert.equal("trace_id" in createGcpFormatters("test").log({}), false);
});

test("a measurement that fails costs no request", async (t) => {
  const warnings = [];
  diag.setLogger({ warn: (...args) => warnings.push(args) });
  const failed = Promise.withResolvers();
  const { stop } = recordRequests({
    createHistogram: () => ({
      record: () => {
        setImmediate(failed.resolve);
        throw new RangeError("jane@example.com");
      },
    }),
  });
  t.after(stop);
  // Node throws a subscriber's error as an uncaught exception, which would fail this test
  started.publish({});
  const answer = await fetch(await listen(t, (req, res) => res.end("answer")));
  assert.equal(await answer.text(), "answer");
  await failed.promise;

  assert.deepEqual(
    warnings.map(([, error]) => error),
    ["TypeError", "RangeError"],
  );
});

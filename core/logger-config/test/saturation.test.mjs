// Saturation: what each export says about this instance's load, and the log line when a value crosses its target.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { availableParallelism, totalmem } from "node:os";
import { setTimeout } from "node:timers/promises";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  createTargetCheck,
  observeSaturation,
  SATURATION_TARGETS,
} from "../dist/saturation.js";

const AGENT = Symbol.for("undici.globalDispatcher.1");
const OWN = {
  "process.cpu.utilization": "1",
  "process.memory.usage": "By",
  "process.memory.utilization": "1",
  "nodejs.eventloop.delay.p99": "s",
};

const recorder = () => {
  const lines = [];
  const at = (level) => (fields) => lines.push([level, fields]);
  return { lines, log: { warn: at("warn"), info: at("info") } };
};

/** Starts the measuring; `collect` is one export: the units and points by metric name, and the readers' errors. */
const observe = (t, log = recorder().log) => {
  const reader = new PeriodicExportingMetricReader({
    exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
  });
  const provider = new MeterProvider({ readers: [reader] });
  const meter = provider.getMeter("test");
  observeSaturation(meter, log);
  t.after(() => provider.shutdown());
  const collect = async () => {
    const { resourceMetrics, errors } = await reader.collect();
    const metrics = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics);
    const by = (read) =>
      Object.fromEntries(metrics.map((m) => [m.descriptor.name, read(m)]));
    return {
      units: by((m) => m.descriptor.unit),
      points: by((m) => m.dataPoints),
      value: (name) => by((m) => m.dataPoints[0].value)[name],
      errors,
    };
  };
  return { meter, collect };
};

const TARGETS = {
  cpu: 0.8,
  memory: 0.8,
  eventLoopDelay: 0.1,
  outboundConnections: 100,
};
for (const [resource, target] of Object.entries(TARGETS)) {
  test(`${resource} logs once above ${target} and once when it is back`, () => {
    const { lines, log } = recorder();
    const check = createTargetCheck(log);
    for (const value of [target, target * 2, target * 3, target, 0]) {
      check(resource, value);
    }

    assert.deepEqual(lines, [
      ["warn", { resource, value: target * 2, target }],
      ["info", { resource, value: target, target }],
    ]);
  });
}

test("each export measures the time since the last one", async (t) => {
  const { collect } = observe(t);
  const exportAfter = async (blockedMs) => {
    const startCpu = process.cpuUsage();
    const start = performance.now();
    // The delay's timer has to run before and after the block
    await setTimeout(50);
    while (performance.now() < start + 50 + blockedMs) {}
    await setTimeout(50);
    const { value } = await collect();
    // Against the test's own reading: on a loaded machine a busy thread gets less than one CPU
    const { user, system } = process.cpuUsage(startCpu);
    const elapsed = (performance.now() - start) * 1000;
    const cpu = (user + system) / (elapsed * availableParallelism());
    const measured = value("process.cpu.utilization") / cpu;
    assert.ok(measured > 0.8 && measured < 1.2, `${measured} of the CPU time`);
    return value;
  };
  const value = await exportAfter(400);
  const delay = value("nodejs.eventloop.delay.p99");
  assert.ok(delay > 0.2 && delay < 10, `${delay} s`);
  const rss = value("process.memory.usage");
  assert.ok(rss > 1e7 && rss <= process.resourceUsage().maxRSS * 1024);
  const limit = rss / value("process.memory.utilization");
  assert.ok(limit > rss && limit <= totalmem(), `a limit of ${limit} bytes`);

  const next = (await exportAfter(100))("nodejs.eventloop.delay.p99");
  assert.ok(next < delay, `${next} s after a shorter block`);
});

test("open connections carry host, port and state only, and every value is held against its target", async (t) => {
  t.after(() => Object.assign(SATURATION_TARGETS, TARGETS));
  for (const resource in TARGETS) {
    SATURATION_TARGETS[resource] = 0;
  }
  const waiting = Promise.withResolvers();
  const server = createServer((req, res) =>
    req.url === "/wait" ? waiting.resolve(res) : res.end("answer"),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close().closeAllConnections());
  const { port } = server.address();
  const { lines, log } = recorder();
  const { collect } = observe(t, log);

  const active = fetch(`http://127.0.0.1:${port}/wait`);
  const held = await waiting.promise;
  const search = `http://127.0.0.1:${port}/red?email=jane@example.com`;
  await fetch(search).then((answer) => answer.text());
  await setTimeout(50);
  const { units, points } = await collect();
  await collect();
  held.end();
  await (await active).text();

  const name = "http.client.open_connections";
  assert.equal(units[name], "{connection}");
  const origin = { "server.address": "127.0.0.1", "server.port": port };
  assert.deepEqual(
    points[name].map(({ attributes, value }) => [attributes, value]),
    [
      [{ ...origin, "http.connection.state": "active" }, 1],
      [{ ...origin, "http.connection.state": "idle" }, 1],
    ],
  );
  // Two exports, one line per resource
  assert.deepEqual(lines.map(([level, f]) => `${level} ${f.resource}`).sort(), [
    "warn cpu",
    "warn eventLoopDelay",
    "warn memory",
    "warn outboundConnections",
  ]);
  const values = lines.map(([, { value }]) => value);
  assert.ok(values.includes(2), "both connections");
});

test("a host whose connections are closed counts 0, not its last value", async (t) => {
  const original = globalThis[AGENT];
  t.after(() => (globalThis[AGENT] = original));
  const { collect } = observe(t);
  const idleAfter = async (stats) => {
    globalThis[AGENT] = { stats };
    const { points } = await collect();
    return points["http.client.open_connections"].at(-1).value;
  };

  assert.equal(
    await idleAfter({ "http://a": { connected: 5, running: 0 } }),
    5,
  );
  assert.equal(await idleAfter({}), 0);
});

for (const [name, agent, failures] of [
  ["a Node without the fetch agent's symbol", undefined, 0],
  ["an unreadable fetch agent", { stats: { "no origin": {} } }, 1],
]) {
  test(`${name} costs the connections and no other metric`, async (t) => {
    const original = globalThis[AGENT];
    globalThis[AGENT] = agent;
    t.after(() => (globalThis[AGENT] = original));
    const { meter, collect } = observe(t);
    meter.createCounter("requests").add(1);
    const { units, errors } = await collect();

    assert.deepEqual(units, { ...OWN, requests: "" });
    assert.equal(errors.length, failures);
  });
}

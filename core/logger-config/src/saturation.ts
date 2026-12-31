import { readFileSync } from "node:fs";
import { availableParallelism, cpus, totalmem } from "node:os";
import { monitorEventLoopDelay } from "node:perf_hooks";
import type {
  BatchObservableResult,
  Meter,
  ObservableResult,
} from "@opentelemetry/api";
import type { Logger } from "pino";

/** The value above which an instance logs a warning, per resource. */
export const SATURATION_TARGETS = {
  /** Share of the available CPUs (`availableCpus`): Upsun's default scale-up threshold. */
  cpu: 0.8,
  /** Share of the container's memory limit: the example in Upsun's autoscaling docs. */
  memory: 0.8,
  /** Event-loop delay, 99th percentile in seconds: "excellent" below it in Upsun's Next.js guide. */
  eventLoopDelay: 0.1,
  /** Open outbound connections of the instance. An estimate without a source: replace it after a load test. */
  outboundConnections: 100,
};
type Resource = keyof typeof SATURATION_TARGETS;

/** Compares values with their targets: one warning when a resource goes above, one info line when it is back. */
export function createTargetCheck(log: Pick<Logger, "warn" | "info">) {
  const above = new Set<Resource>();
  return (resource: Resource, value: number): void => {
    const target = SATURATION_TARGETS[resource];
    if (value > target === above.has(resource)) {
      return;
    }
    if (above.delete(resource)) {
      log.info({ resource, value, target }, "saturation back within target");
    } else {
      above.add(resource);
      log.warn({ resource, value, target }, "saturation above target");
    }
  };
}

/** The CPUs this instance may use: its container's cgroup v2 limit, which can be a fraction, else Node's whole number. */
export function availableCpus(file = "/sys/fs/cgroup/cpu.max"): number {
  let limit = NaN;
  try {
    // `<quota> <period>` in microseconds, or `max <period>` without a limit
    const [quota, period] = readFileSync(
      // Else the storefront's build traces the whole project into its output
      /* turbopackIgnore: true */ file,
      "utf8",
    ).split(" ");
    limit = Number(quota) / Number(period);
  } catch {
    // No cgroup v2 here
  }
  return Math.min(limit, cpus().length) || availableParallelism();
}

type OriginStats = Record<string, { connected: number; running: number }>;

/**
 * The connections of Node's own `fetch` per origin. Its agent is reachable only through an internal symbol and has no
 * limit of its own; `undefined` when a Node version has neither. Clients with their own agent are not in it.
 */
function fetchConnections(): OriginStats | undefined {
  const agents = globalThis as {
    [key: symbol]: { stats?: OriginStats } | undefined;
  };
  // On Node 26 `.1` is a wrapper without `stats`; older Node versions have only `.1`
  const agent =
    agents[Symbol.for("undici.globalDispatcher.2")] ??
    agents[Symbol.for("undici.globalDispatcher.1")];
  return agent?.stats;
}

/** Measures this instance's CPU, memory, event-loop delay and outbound connections at each export, against the targets. */
export function observeSaturation(
  meter: Meter,
  log: Pick<Logger, "warn" | "info">,
): void {
  const check = createTargetCheck(log);
  const share = { unit: "1" };
  const cpu = meter.createObservableGauge("process.cpu.utilization", share);
  const memory = meter.createObservableUpDownCounter("process.memory.usage", {
    unit: "By",
  });
  const memoryShare = meter.createObservableGauge(
    "process.memory.utilization",
    share,
  );
  const loopDelay = meter.createObservableGauge("nodejs.eventloop.delay.p99", {
    unit: "s",
  });
  const connections = meter.createObservableUpDownCounter(
    "http.client.open_connections",
    { unit: "{connection}" },
  );

  const cpuCount = availableCpus();
  // 0 or a huge number without a container limit: the machine's memory then
  const memoryLimit = Math.min(
    process.constrainedMemory() || Infinity,
    totalmem(),
  );
  // Its timer does not keep the process alive: nothing to stop at shutdown
  const delay = monitorEventLoopDelay();
  delay.enable();
  let lastCpu = process.cpuUsage();
  let lastTime = performance.now();

  const observe = (result: BatchObservableResult) => {
    const used = process.cpuUsage(lastCpu);
    const elapsedMicros = (performance.now() - lastTime) * 1000;
    lastCpu = process.cpuUsage();
    lastTime = performance.now();
    const cpuShare = (used.user + used.system) / (elapsedMicros * cpuCount);
    result.observe(cpu, cpuShare);
    check("cpu", cpuShare);

    const rss = process.memoryUsage.rss();
    result.observe(memory, rss);
    result.observe(memoryShare, rss / memoryLimit);
    check("memory", rss / memoryLimit);

    const p99 = delay.percentile(99) / 1e9;
    delay.reset();
    result.observe(loopDelay, p99);
    check("eventLoopDelay", p99);
  };
  // Every origin seen: the SDK would repeat the last value of one the agent has dropped
  const origins = new Set<string>();
  // On its own: the SDK drops all a callback observed when it throws, and this one reads a Node internal
  const observeConnections = (result: ObservableResult) => {
    const stats = fetchConnections();
    if (!stats) {
      return;
    }
    let open = 0;
    Object.keys(stats).forEach((origin) => origins.add(origin));
    for (const origin of origins) {
      const { connected = 0, running = 0 } = stats[origin] ?? {};
      open += connected;
      const { hostname, port, protocol } = new URL(origin);
      const server = {
        "server.address": hostname,
        "server.port": Number(port) || (protocol === "https:" ? 443 : 80),
      };
      const active = Math.min(running, connected);
      for (const [state, count] of [
        ["active", active],
        ["idle", connected - active],
      ] as const) {
        result.observe(count, {
          ...server,
          "http.connection.state": state,
        });
      }
    }
    check("outboundConnections", open);
  };
  meter.addBatchObservableCallback(observe, [
    cpu,
    memory,
    memoryShare,
    loopDelay,
  ]);
  connections.addCallback(observeConnections);
}

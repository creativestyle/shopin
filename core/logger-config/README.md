# @core/logger-config

Shared Pino logger configuration (log level, pretty print), traces, request metrics and load metrics for BFF and presentation.

## Usage

Import helpers (e.g. `getLogLevel`, `isPrettyPrintEnabled`, formatters) from `@core/logger-config`. Env: `LOG_LEVEL`, `LOG_PRETTY_PRINT` (see root `.env.example`).

## What a log line never carries

`createGcpFormatters` runs every log object through `scrubLog` (`src/scrub.ts`), at any depth, class instances included:

- keys of secrets and personal data (passwords, tokens, secrets, API and signing keys, cookies, authorization headers, e-mail, names, date of birth, phone numbers, address fields, IP, user agent) become `[REDACTED]`;
- e-mail addresses and tokens (`Bearer`/`Basic` values, JWTs, `token=`/`password=`/`secret=`/`api_key=` assignments) inside string values are replaced;
- errors (an `Error`, or an object under `err`/`error`) become `{ status, code }`; a string there keeps only a leading status and its `correlationId: <uuid>`, only in UUID shape (the BFF client's error text), anything else in it becomes `[REDACTED]`.

The message text goes through the same string rules (`scrubLogMethod`, set as `hooks.logMethod` in both loggers); an error logged without a message gets its name as the message. Phone numbers and street text inside free text are not detected, and child-logger bindings are not scrubbed: log variable data as fields, with a fixed message; bind only ids.

## Traces and metrics

`startTracing(serviceName)` (`@core/logger-config/tracing`) exports over OTLP/HTTP, from both apps. Without an endpoint it registers nothing.

| Variable                                                                    | Effect                                         |
| --------------------------------------------------------------------------- | ---------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                                               | Spans and metrics                              |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | That signal only, sent to exactly this address |
| `OTEL_METRICS_EXPORTER=none`                                                | No metrics, whatever the endpoint              |

- **Request metric:** the histogram `http.server.request.duration` (seconds), once per request, with method, status, `http.route` (the pattern, never the path) and `shopin.outcome`: `error` (5xx), `degraded` (answered with fallback or empty content), `slow` (over `LATENCY_LIMIT_MS`, 800 ms, in `@config/constants`), else `ok`. The first that applies counts. Its count is the traffic; the share that is not `ok` is the error rate. Marked synthetic traffic and the storefront's static files (`/_next/static/`) are not recorded.
- **Instances:** spans and metrics carry `service.instance.id`, a random id per process. `OTEL_RESOURCE_ATTRIBUTES` is not read, so an id set there is ignored.
- **Fallbacks:** code that catches a failure and answers with less calls `markDegraded()` (`@core/logger-config/request-record`; integrations import it from `@core/integration-kit`). It has to run within the request. A page served from the storefront's cache is not marked again. A fallback in the BFF counts on the BFF's request only; the storefront page built from it stays `ok`, so read both services. The side steps of sign-in and sign-up (setting up the cart and wishlist, merging them, copying guest carts) don't call `markDegraded()` themselves, on purpose: the shopper is still signed in or registered. A fallback inside an integration they call still counts: with commercetools, a sign-in whose active cart can't be read is `degraded`.
- **Port spans:** with traces on, the BFF records one span per port call, `<category> <integration> <service>.<method>`, under the request's span. It carries the platform's last status; each 429 or 5xx is also an event, so a failure that a retry got past stays visible. Arguments, URLs and error messages are never recorded.
- **Load:** at each metrics export (every minute) both apps measure their own instance against the targets below, which are constants (`SATURATION_TARGETS` in `src/saturation.ts`). When a value goes above its target, the app logs one warning, `saturation above target`, with `resource`, `value` and `target`; when it is back, one info line, `saturation back within target`. Set an alert on the warning. The CPU share is of the container's limit (cgroup v2, `/sys/fs/cgroup/cpu.max`), which can be a fraction of a CPU. When that file has no limit or can't be read (cgroup v1), it is of `os.availableParallelism()`, a whole number of at least 1.
- **Log lines:** `createGcpFormatters` adds `trace_id` and `span_id` to each line written within a request. With no endpoint set there is no trace; the BFF's lines keep their `correlationId`.

| `resource` in the log line | Metric                                                                     | Measured                                                                                           | Target                                                                           |
| -------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `cpu`                      | `process.cpu.utilization`                                                  | Share of the available CPUs since the last export                                                  | 0.8                                                                              |
| `memory`                   | `process.memory.utilization`, and in bytes `process.memory.usage`          | Share of the container's memory limit; without a limit, of the machine's memory                    | 0.8                                                                              |
| `eventLoopDelay`           | `nodejs.eventloop.delay.p99`                                               | 99th percentile in seconds since the last export                                                   | 0.1                                                                              |
| `outboundConnections`      | `http.client.open_connections`, by host, port and state (`active`, `idle`) | Open connections of Node's `fetch`; a client with its own agent, such as Algolia's, is not counted | 100 per instance: an estimate without a source, to be replaced after a load test |

The connections are read from an internal object of Node: if a Node version drops it, that metric is missing and the others stay. To turn the load metrics and their log lines off, turn the metrics off: `OTEL_METRICS_EXPORTER=none`, or no endpoint.

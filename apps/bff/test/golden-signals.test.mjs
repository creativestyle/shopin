// The golden signals of the built BFF on the mocks, as a collector receives them: a request span with a child span per
// port call, the request's log lines with its trace id, and one metric point per request by route pattern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { skip, startBff } from './support/start-bff.mjs'

const SERVER_SPAN = 2
// Loaded before the BFF: its product lists fail, as with a commerce platform that is down
const LISTS_FAIL = `data:text/javascript,${encodeURIComponent(`
  import { createRequire } from 'node:module'
  const path = ${JSON.stringify(fileURLToPath(new URL('../dist/features/product-collection/product-collection.service.js', import.meta.url)))}
  const { ProductCollectionService } = createRequire(path)(path)
  ProductCollectionService.prototype.getProductCollectionPage = async () => {
    throw new Error('down')
  }
`)}`

// Loaded before every BFF: on a loaded machine its first request takes longer than the latency limit, and is `slow`
const NO_SLOW = `data:text/javascript,${encodeURIComponent(`
  import constants from ${JSON.stringify(new URL('latency.js', import.meta.resolve('@config/constants')).href)}
  constants.LATENCY_LIMIT_MS = Infinity
`)}`

const plain = (attributes) =>
  Object.fromEntries(
    attributes.map(({ key, value }) => [key, Object.values(value)[0]])
  )

/** Runs `requests` against a BFF that exports to a stub collector, stops it, and returns what the collector got. */
async function record(t, requests, env = {}) {
  const exports = []
  const server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8').on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      exports.push(JSON.parse(body))
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const bff = await startBff(
    {
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
      ...env,
    },
    [`--import=${NO_SLOW}`]
  )
  t.after(bff.stop)
  const start = bff.lines.length
  await requests(bff.url)
  // Well before the batches' own timers: the shutdown sends what is queued
  bff.stop()

  // The run's --test-timeout ends a wait for an export that never comes
  const has = (key) => exports.some((body) => body[key])
  while (!has('resourceSpans') || !has('resourceMetrics')) {
    await setTimeout(50)
  }
  const spans = exports
    .flatMap(({ resourceSpans = [] }) => resourceSpans)
    .flatMap(({ scopeSpans }) => scopeSpans.flatMap(({ spans }) => spans))
    .map((span) => ({ ...span, attributes: plain(span.attributes) }))
  const points = exports
    .flatMap(({ resourceMetrics = [] }) => resourceMetrics)
    .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap((s) => s.metrics))
    .filter(({ name }) => name === 'http.server.request.duration')
    .flatMap(({ histogram }) => histogram.dataPoints)
    .map(({ attributes, count }) => {
      const point = plain(attributes)
      return [
        point['http.route'],
        point['http.response.status_code'],
        point['shopin.outcome'],
        Number(count),
      ]
    })
  const metrics = exports.find((body) => body.resourceMetrics)
  return {
    spans,
    points,
    resource: plain(metrics.resourceMetrics[0].resource.attributes),
    sent: JSON.stringify(exports),
    lines: bff.lines.slice(start).map((line) => JSON.parse(line)),
  }
}

test(
  'one request is a request span with a child span per port call, and its log lines carry the trace id',
  { skip },
  async (t) => {
    const id = randomUUID()
    const { spans, points, resource, lines, sent } = await record(t, (url) =>
      fetch(`${url}/content/page/homepage?q=red+shoes&email=jane@example.com`, {
        headers: { 'x-correlation-id': id, 'cookie': 'c=jane' },
      })
    )

    const request = spans.find(({ kind }) => kind === SERVER_SPAN)
    assert.equal(request.attributes['http.route'], '/bff/content/page/:slug')
    const children = spans.filter((span) => span !== request)
    assert.deepEqual(
      new Set(children.map(({ name }) => name)),
      new Set([
        'cms mock pageService.getPage',
        'commerce mock productCollectionService.getProductCollection',
      ])
    )
    for (const { name, traceId, parentSpanId } of children) {
      assert.equal(traceId, request.traceId, name)
      assert.equal(parentSpanId, request.spanId, name)
    }

    const own = lines.filter(({ correlationId }) => correlationId === id)
    assert.ok(own.length > 0)
    for (const line of own) {
      assert.equal(line.trace_id, request.traceId, line.msg)
    }
    assert.deepEqual(points, [['/bff/content/page/:slug', 200, 'ok', 1]])
    assert.match(resource['service.instance.id'], /^[\da-f-]{36}$/)
    assert.doesNotMatch(sent, /shoes|jane|example\.com/)
    assert.match(sent, /"process\.cpu\.utilization"/)
  }
)

test(
  'an answer without its products counts as degraded, unknown paths share a route and synthetic traffic is left out',
  { skip },
  async (t) => {
    const { spans, points, lines } = await record(
      t,
      async (url) => {
        await fetch(`${url}/content/page/homepage`)
        await fetch(`${url}/content/page/about`)
        await fetch(`${url}/no-such-path/jane`)
        await fetch(`${url}/another`)
        await fetch(`${url}/content/page/about`, {
          headers: { 'x-synthetic-traffic': '1' },
        })
      },
      { NODE_OPTIONS: `--import=${LISTS_FAIL}` }
    )

    assert.deepEqual(points.sort(), [
      ['/bff/content/page/:slug', 200, 'degraded', 1],
      ['/bff/content/page/:slug', 200, 'ok', 1],
      ['/bff/{*path}', 404, 'ok', 2],
    ])
    // Not only the request line: what a request logs on the way has its trace too
    const warning = lines.find(({ msg }) =>
      msg?.startsWith('Product collection')
    )
    const homepage = spans.find(
      ({ attributes }) =>
        attributes['url.path'] === '/bff/content/page/homepage'
    )
    assert.equal(warning.trace_id, homepage.traceId)
  }
)

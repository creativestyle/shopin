// Synthetic traffic against the built BFF: a request marked with the synthetic-traffic header is logged with the
// marker and gets no privilege from it (still rate-limited). Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { skip, startBff } from './support/start-bff.mjs'

const MARKED = { 'x-synthetic-traffic': '1' }

/** The BFF's request log line for `correlationId`, once written. */
async function requestLine(lines, correlationId) {
  for (let i = 0; i < 50; i++) {
    const line = lines
      .map((text) => JSON.parse(text))
      .find((entry) => entry.correlationId === correlationId)
    if (line) {
      return line
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.fail(`no request line for ${correlationId}`)
}

const get = (url, correlationId, headers = {}) =>
  fetch(`${url}/store-config`, {
    headers: { 'x-correlation-id': correlationId, ...headers },
  })

test(
  'a marked request is logged with the marker and still rate-limited',
  { skip },
  async (t) => {
    const { url, lines, stop } = await startBff({
      BFF_RATE_LIMIT_ENABLED: 'true',
      BFF_RATE_LIMIT_LIMIT: '1',
      BFF_RATE_LIMIT_TTL: '60000',
    })
    t.after(stop)

    const [firstId, secondId] = [randomUUID(), randomUUID()]
    const first = await get(url, firstId, MARKED)
    const second = await get(url, secondId, MARKED)

    assert.equal(first.status, 200)
    assert.equal(second.status, 429)
    assert.equal((await requestLine(lines, firstId)).synthetic, true)
    assert.equal((await requestLine(lines, secondId)).synthetic, true)
  }
)

test('only the exact marker value marks a request', { skip }, async (t) => {
  const { url, lines, stop } = await startBff()
  t.after(stop)

  const [unmarkedId, otherValueId] = [randomUUID(), randomUUID()]
  await get(url, unmarkedId)
  await get(url, otherValueId, { 'x-synthetic-traffic': 'true' })

  assert.equal((await requestLine(lines, unmarkedId)).synthetic, undefined)
  assert.equal((await requestLine(lines, otherValueId)).synthetic, undefined)
})

/** An OTLP/HTTP collector on a free port: the spans it received, flattened with their attributes. */
async function startCollector(t) {
  const spans = []
  const server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8').on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      for (const { scopeSpans } of JSON.parse(body).resourceSpans ?? []) {
        for (const span of scopeSpans.flatMap((scope) => scope.spans)) {
          spans.push(
            Object.fromEntries(
              span.attributes.map(({ key, value }) => [
                key,
                Object.values(value)[0],
              ])
            )
          )
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}`, spans }
}

/** The server span of the request to `path`, once exported (the batch goes out every 5 s). */
async function spanOf(spans, path) {
  for (let i = 0; i < 100; i++) {
    const span = spans.find((attributes) => attributes['url.path'] === path)
    if (span) {
      return span
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail(`no span for ${path}`)
}

test(
  "a marked request's server span carries the marker",
  { skip },
  async (t) => {
    const collector = await startCollector(t)
    const { url, stop } = await startBff({
      OTEL_EXPORTER_OTLP_ENDPOINT: collector.url,
    })
    t.after(stop)

    await fetch(`${url}/store-config?token=secret`, { headers: MARKED })
    await fetch(`${url}/navigation`)

    const marked = await spanOf(collector.spans, '/bff/store-config')
    assert.equal(marked.synthetic, true)
    // Like the request log: no query string, no client data
    assert.equal(marked['url.query'], undefined)
    assert.equal(marked['client.address'], undefined)
    assert.equal(marked['user_agent.original'], undefined)
    assert.equal(
      (await spanOf(collector.spans, '/bff/navigation')).synthetic,
      undefined
    )
  }
)

test('a stopped BFF exports the spans still queued', { skip }, async (t) => {
  const collector = await startCollector(t)
  const { url, stop } = await startBff({
    OTEL_EXPORTER_OTLP_ENDPOINT: collector.url,
  })
  t.after(stop)

  await fetch(`${url}/navigation`)
  // SIGTERM well before the batch's 5 s timer: only the shutdown can send the span
  stop()

  // spanOf fails when it never arrives
  await spanOf(collector.spans, '/bff/navigation')
})

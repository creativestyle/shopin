// Synthetic traffic against the built BFF: a request marked with the synthetic-traffic header is logged with the
// marker and gets no privilege from it (still rate-limited). Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'

const LISTENING = 'Nest application successfully started'
const MARKED = { 'x-synthetic-traffic': '1' }
const wiring = createRequire(import.meta.url)('@config/shop')
const skip = wiring.installed.every(({ id }) => id === 'mock')
  ? false
  : 'needs the all-mock config: a vendor would reach its platform'

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/** Starts the built BFF with `env` on top of the keys it needs; resolves once it listens. */
async function startBff(t, env) {
  const port = await freePort()
  const key = () => randomBytes(32).toString('base64')
  const bff = spawn(process.execPath, ['dist/main.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      JWT_ENCRYPTION_KEY: key(),
      JWT_SIGNING_KEY: key(),
      CSRF_TOKEN_ENCRYPTION_KEY: key(),
      CSRF_TOKEN_SIGNING_KEY: key(),
      FRONTEND_URL: 'http://localhost:3000',
      PORT: String(port),
      LOG_LEVEL: 'info',
      LOG_PRETTY_PRINT: 'false',
      ...env,
    },
  })
  t.after(() => bff.kill())
  const lines = []
  await new Promise((resolve, reject) => {
    let rest = ''
    const read = (chunk) => {
      const complete = (rest + chunk).split('\n')
      rest = complete.pop()
      lines.push(...complete.filter(Boolean))
      if (lines.some((line) => line.includes(LISTENING))) {
        resolve()
      }
    }
    bff.stdout.setEncoding('utf8').on('data', read)
    bff.stderr.setEncoding('utf8').on('data', read)
    bff.on('exit', (code) =>
      reject(new Error(`the BFF exited (${code}):\n${lines.join('\n')}`))
    )
  })
  return { url: `http://127.0.0.1:${port}/bff`, lines }
}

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
    const { url, lines } = await startBff(t, {
      BFF_RATE_LIMIT_ENABLED: 'true',
      BFF_RATE_LIMIT_LIMIT: '1',
      BFF_RATE_LIMIT_TTL: '60000',
    })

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
  const { url, lines } = await startBff(t, {})

  const [unmarkedId, otherValueId] = [randomUUID(), randomUUID()]
  await get(url, unmarkedId)
  await get(url, otherValueId, { 'x-synthetic-traffic': 'true' })

  assert.equal((await requestLine(lines, unmarkedId)).synthetic, undefined)
  assert.equal((await requestLine(lines, otherValueId)).synthetic, undefined)
})

/** An OTLP/HTTP collector on a free port: the spans it received, flattened with their attributes. */
async function startCollector(t) {
  const spans = []
  const server = createHttpServer((req, res) => {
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
    const { url } = await startBff(t, {
      OTEL_EXPORTER_OTLP_ENDPOINT: collector.url,
    })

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

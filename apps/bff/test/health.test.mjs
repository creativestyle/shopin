// The health and readiness routes on the built BFF: they answer while every platform fails, stay out of the request
// log and the rate limits, and a BFF that got a stop signal is not ready. Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { connect } from 'node:net'
import { text } from 'node:stream/consumers'
import { skip, startBff } from './support/start-bff.mjs'

const ROUTES = { health: { status: 'ok' }, ready: { status: 'ready' } }

/** The paths in the request log once the line of a new request to `/csrf/token` is there: earlier lines came before. */
async function loggedPaths(url, lines) {
  const id = randomUUID()
  await fetch(`${url}/csrf/token`, { headers: { 'x-correlation-id': id } })
  for (;;) {
    const entries = lines.map((line) => JSON.parse(line))
    if (entries.some(({ correlationId }) => correlationId === id)) {
      return entries.flatMap(({ req }) => (req ? [req.path] : []))
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** Resolves once the port refuses a new connection: the server has closed. The test's time limit ends a wait in vain. */
async function refusal(port) {
  for (;;) {
    const socket = connect(port, '127.0.0.1')
    const error = await once(socket, 'connect').then(
      () => undefined,
      (reason) => reason
    )
    socket.destroy()
    if (error?.code === 'ECONNREFUSED') {
      return
    }
  }
}

test('both answer while every platform fails', { skip }, async (t) => {
  const { url, stop } = await startBff({}, [
    '--require',
    new URL('support/reject-platforms.cjs', import.meta.url).pathname,
  ])
  t.after(stop)

  for (const path of ['store-config', 'content/header']) {
    assert.equal((await fetch(`${url}/${path}`)).status, 503, path)
  }
  for (const [route, body] of Object.entries(ROUTES)) {
    const response = await fetch(`${url}/${route}`)
    assert.equal(response.status, 200, route)
    assert.deepEqual(await response.json(), body)
    assert.equal(response.headers.get('set-cookie'), null, route)
  }
})

test('neither is in the request log', { skip }, async (t) => {
  const { url, lines, stop } = await startBff()
  t.after(stop)

  for (const route of Object.keys(ROUTES)) {
    assert.equal((await fetch(`${url}/${route}`)).status, 200, route)
  }

  assert.deepEqual(await loggedPaths(url, lines), ['/bff/csrf/token'])
})

test('neither is rate-limited, other routes are', { skip }, async (t) => {
  const { url, stop } = await startBff({
    BFF_RATE_LIMIT_ENABLED: 'true',
    BFF_RATE_LIMIT_LIMIT: '1',
    BFF_RATE_LIMIT_TTL: '60000',
    BFF_RATE_LIMIT_SECURE_LIMIT: '1',
    BFF_RATE_LIMIT_SECURE_TTL: '60000',
  })
  t.after(stop)
  const statuses = async (path) => {
    const first = await fetch(`${url}/${path}`)
    const second = await fetch(`${url}/${path}`)
    return [first.status, second.status]
  }

  for (const route of Object.keys(ROUTES)) {
    assert.deepEqual(await statuses(route), [200, 200], route)
  }
  assert.deepEqual(await statuses('csrf/token'), [200, 429])
})

test(
  'after a stop signal, ready answers 503 on an open connection and new ones are refused',
  { skip },
  async (t) => {
    const { url, stop } = await startBff()
    t.after(stop)
    const { port } = new URL(url)
    // Begun before the signal, finished after it: an idle connection would be closed with the server
    const open = connect(port, '127.0.0.1')
    t.after(() => open.destroy())
    await once(open, 'connect')
    open.write('GET /bff/ready HTTP/1.1\r\nHost: bff\r\n')
    // Answered on another connection, so the BFF has read the lines above
    assert.equal((await fetch(`${url}/ready`)).status, 200)

    stop()
    await refusal(port)
    open.write('Connection: close\r\n\r\n')

    const answer = await text(open)
    assert.match(answer, /^HTTP\/1\.1 503 /)
    assert.deepEqual(JSON.parse(answer.split('\r\n\r\n')[1]), {
      statusCode: 503,
      message: 'Service unavailable',
    })
  }
)

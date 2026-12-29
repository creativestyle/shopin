// The request log of the built BFF for a body its parsers refuse: they run before any route, and the request is
// still logged once, as a client error. Run after `nest build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skip, startBff } from './support/start-bff.mjs'

/** The BFF's request lines for `correlationId`, once at least one is written. */
async function requestLines(lines, correlationId) {
  for (let i = 0; i < 50; i++) {
    const found = lines
      .map((text) => JSON.parse(text))
      .filter((entry) => entry.correlationId === correlationId)
    if (found.length > 0) {
      // A second line would follow at once
      await new Promise((resolve) => setTimeout(resolve, 50))
      return lines
        .map((text) => JSON.parse(text))
        .filter((entry) => entry.correlationId === correlationId)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.fail(`no request line for ${correlationId}`)
}

test(
  'a body the parsers refuse is logged once as a client error',
  { skip },
  async (t) => {
    const { url, lines, stop } = await startBff()
    t.after(stop)

    for (const [status, code, headers, body] of [
      [
        413,
        'PayloadTooLargeError',
        { 'content-type': 'application/json' },
        JSON.stringify({ name: 'a'.repeat(300_000) }),
      ],
      [
        415,
        'UnsupportedMediaTypeError',
        { 'content-type': 'application/json; charset=klingon' },
        '{}',
      ],
    ]) {
      const correlationId = randomUUID()
      const response = await fetch(`${url}/cart/items`, {
        method: 'POST',
        headers: { 'x-correlation-id': correlationId, ...headers },
        body,
      })

      assert.equal(response.status, status)
      assert.equal(response.headers.get('x-correlation-id'), correlationId)
      const [line, ...more] = await requestLines(lines, correlationId)
      assert.deepEqual(more, [])
      assert.equal(line.severity, 'WARNING')
      assert.equal(line.res.statusCode, status)
      assert.deepEqual(line.exception, { status, code })
    }
  }
)

test('a request a route answers is logged once', { skip }, async (t) => {
  const { url, lines, stop } = await startBff()
  t.after(stop)
  const correlationId = randomUUID()

  await fetch(`${url}/store-config`, {
    headers: { 'x-correlation-id': correlationId },
  })

  assert.equal((await requestLines(lines, correlationId)).length, 1)
})

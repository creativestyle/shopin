// The built BFF's start serves its API docs only when NODE_ENV is not production.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { skip, startBff } from './support/start-bff.mjs'

// The start log does not print the port, so PORT=0 won't do: take a free one.
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

async function getApiJson(NODE_ENV) {
  const port = await freePort()
  const { stop } = await startBff({ PORT: String(port), NODE_ENV }, [
    '--require',
    new URL('support/allow-demo-in-production.cjs', import.meta.url).pathname,
  ])
  try {
    const response = await fetch(`http://localhost:${port}/api-json`)
    return { status: response.status, body: await response.text() }
  } finally {
    stop()
  }
}

test('with NODE_ENV=production, /api-json answers 404', { skip }, async () => {
  assert.equal((await getApiJson('production')).status, 404)
})

test(
  'with NODE_ENV=development, /api-json serves the document',
  { skip },
  async () => {
    const { status, body } = await getApiJson('development')
    assert.equal(status, 200)
    assert.ok(Object.keys(JSON.parse(body).paths).length > 0)
  }
)

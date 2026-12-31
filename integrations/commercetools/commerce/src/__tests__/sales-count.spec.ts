import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { FAKE_ENV } from './support/fake-commercetools'

/** The command as `test:build` compiles it */
const COMMAND = join(__dirname, '../scripts/sales-count.js')
const SECRET = 'sales-secret'
const TOKEN = 'sales-token'
const CREDENTIALS = Buffer.from(`sales-client:${SECRET}`).toString('base64')
/** What the project holds: one order of two units, and no group of synthetic checks */
const HELD: Record<string, object[]> = {
  '/product-types': [{ id: 'type-1', version: 1 }],
  '/product-projections': [
    { id: 'a', version: 1, masterVariant: {}, variants: [] },
  ],
  '/orders': [{ id: 'o1', lineItems: [{ productId: 'a', quantity: 2 }] }],
}

/** Runs the command as a process against a fake that knows only the sales client and answers 403 for `refused` */
async function run({ env = {}, scope = 'manage_project', refused = '' }) {
  const writes: string[] = []
  const server = http.createServer((req, res) => {
    const path = req.url!.replace(/^\/fake-project|\?.*$/g, '')
    let status = path === refused ? 403 : 200
    let body: object = { results: HELD[path] }
    if (path === '/oauth/token') {
      status = req.headers.authorization === `Basic ${CREDENTIALS}` ? 200 : 401
      body = { access_token: TOKEN, scope: `${scope}:fake-project` }
    } else if (req.method === 'POST') {
      writes.push(path)
    } else if (!HELD[path]) {
      status = 404
    }
    res.writeHead(status, { 'Content-Type': 'application/json' })
    const refusal = { statusCode: status, message: `refused ${path}` }
    res.end(JSON.stringify(status === 200 ? body : refusal))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const all = {
    ...FAKE_ENV,
    COMMERCETOOLS_API_URL: url,
    COMMERCETOOLS_AUTH_URL: url,
    COMMERCETOOLS_SALES_CLIENT_ID: 'sales-client',
    COMMERCETOOLS_SALES_CLIENT_SECRET: SECRET,
    ...env,
  }
  return new Promise<{ code: unknown; stderr: string; writes: string[] }>(
    (done) =>
      execFile(process.execPath, [COMMAND], { env: all }, (error, _, stderr) =>
        server.close(() => done({ code: error?.code ?? 0, stderr, writes }))
      )
  )
}

describe('sales:count', () => {
  it('counts with its own API client and exits 0', async () => {
    const { code, stderr, writes } = await run({})
    assert.equal(code, 0, stderr)
    assert.deepEqual(writes, ['/product-types/type-1', '/products/a'])
  })

  const id = 'COMMERCETOOLS_SALES_CLIENT_ID'
  for (const [name, fault, reason] of [
    ['missing variable', { env: { [id]: '' } }, `${id} is not set`],
    ['rejected client', { env: { [id]: 'other' } }, `rejected ${id}`],
    ['missing scope', { scope: 'view_orders' }, 'lacks view_products'],
    ['failed read', { refused: '/orders' }, 'refused /orders'],
  ] as const) {
    it(`exits 1 with the reason and no secret on a ${name}`, async () => {
      const { code, stderr, writes } = await run(fault)
      assert.equal(code, 1)
      assert.match(stderr, new RegExp(`^Sales count failed: .*${reason}`))
      assert.doesNotMatch(
        stderr,
        new RegExp(`${SECRET}|${CREDENTIALS}|${TOKEN}`)
      )
      assert.deepEqual(writes, [])
    })
  }
})

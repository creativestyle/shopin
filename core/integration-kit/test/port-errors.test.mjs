/**
 * Errors are translated where they arise (story criterion 15), by one mechanism the BFF and `buildPort` share
 * (`translatePortErrors`, `@core/integration-kit/core`): the integration's own `errors` first, then the vendor-neutral
 * network check (refused or unreachable 503, timed out 504). An error nobody translates is thrown as it was (the BFF
 * answers 500).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import kit from '../dist/index.js'
import core from '../dist/core.js'
import testing from '../dist/testing.js'

const { translatePortErrors } = core

/** As undici fails: fetch's TypeError with the socket's error (its `code`) as the cause. */
const fetchFailed = (code) =>
  new TypeError('fetch failed', {
    cause: Object.assign(new Error(`connect ${code}`), { code }),
  })

/** The meaning a port without its own `errors` gives `error`: the network check alone; undefined when none. */
const networkFailure = (error) =>
  translatePortErrors(
    { productService: { get: async () => Promise.reject(error) } },
    'commerce',
    { raise: (meaning) => meaning }
  )
    .productService.get()
    .catch((x) => (x === error ? undefined : x))

test('the network check: refused or unreachable is 503, a timeout 504, also as the cause; anything else is not one', async () => {
  for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN']) {
    assert.deepEqual(
      await networkFailure(fetchFailed(code)),
      { status: 503 },
      code
    )
  }
  for (const code of ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT']) {
    assert.deepEqual(
      await networkFailure(fetchFailed(code)),
      { status: 504 },
      code
    )
  }
  assert.deepEqual(
    await networkFailure(new DOMException('timed out', 'TimeoutError')),
    { status: 504 }
  )
  // a bug, or fetch's error without the socket's code: not a network failure
  assert.equal(await networkFailure(new TypeError('a bug')), undefined)
  assert.equal(await networkFailure(new TypeError('fetch failed')), undefined)
})

test("translatePortErrors: the integration's meaning first (a 5xx is 502), then the network check; an unknown error stays as it was", async () => {
  const bug = new TypeError('a bug')
  const upstream = Object.assign(new Error('platform says 500'), {
    statusCode: 500,
  })
  const port = translatePortErrors(
    { productService: { get: async (e) => Promise.reject(e) } },
    'commerce',
    {
      errors: (e) => (e.statusCode >= 500 ? { status: 502 } : undefined),
      raise: (meaning, cause) => ({ status: meaning.status, cause }),
    }
  )
  const failed = (e) => port.productService.get(e).catch((x) => x)
  assert.deepEqual(await failed(upstream), { status: 502, cause: upstream })
  assert.equal((await failed(fetchFailed('ECONNREFUSED'))).status, 503)
  assert.equal((await failed(fetchFailed('ETIMEDOUT'))).status, 504)
  assert.equal(await failed(bug), bug)
})

test("buildPort: a port that calls its platform over fetch fails as the BFF serves it, so the contract's 5xx case passes", async () => {
  await import('reflect-metadata')
  const { buildPort, commerceContract } = testing
  const definition = kit.port('commerce', {
    useFactory: () => ({
      productService: {
        // no own handling: a refused connection rejects with fetch's TypeError, a 5xx with the platform's error
        async getProduct() {
          const res = await fetch('https://platform.invalid/products/p')
          if (!res.ok) {
            throw Object.assign(new Error('platform failed'), {
              statusCode: res.status,
            })
          }
          return res.json()
        },
      },
    }),
    errors: (e) => (e.statusCode >= 500 ? { status: 502 } : undefined),
  })
  const errorCase = commerceContract(
    () => buildPort(definition, { storefrontUrl: 'https://shop.test' }),
    { product: { slug: 'p' } }
  ).find((c) => c.name.includes('is 502, 503 or 504'))
  const skipped = []
  await errorCase.run({ skip: (why) => skipped.push(why) })
  assert.deepEqual(skipped, [])
})

// A platform that takes a request and never answers, on the built BFF: a stand-in commerce (patched into the wiring
// before it loads) reads it with the kit's fetch and a timeout, as the integrations do. The shopper gets the 504 body.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { Module } from '@nestjs/common'
import { retryingFetch } from '@core/integration-kit'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const TIMEOUT_MS = 300

let asked = 0
const platform = createServer(() => asked++)
before(() => once(platform.listen(0, '127.0.0.1'), 'listening'))
after(() => {
  platform.closeAllConnections()
  platform.close()
})

const read = retryingFetch(() => true)
const hungCommerce = {
  getServices: () => ({
    navigationService: {
      getNavigation: () =>
        read(`http://127.0.0.1:${platform.address().port}/navigation`, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
    },
  }),
}

const wiring = createRequire(import.meta.url)('@config/shop')
const commerce = wiring.installed.find(
  ({ id, integration }) =>
    id === 'mock' && integration.descriptor.category === 'commerce'
)
if (commerce) {
  class HungCommerce {}
  Module({
    providers: [{ provide: 'HUNG_COMMERCE', useValue: hungCommerce }],
    exports: ['HUNG_COMMERCE'],
  })(HungCommerce)
  commerce.integration = {
    ...commerce.integration,
    module: HungCommerce,
    port: 'HUNG_COMMERCE',
    classifyError: (error) =>
      error?.name === 'TimeoutError' ? 'timeout' : undefined,
  }
}
const { cases, server } = await nestApp(['commerce'], { errorFilter: true })

test(
  'a read of a platform that hangs answers 504 with the generic body once its timeout has passed',
  cases,
  async () => {
    const start = performance.now()
    const response = await request(server()).get('/bff/navigation')
    const took = performance.now() - start

    assert.equal(response.status, 504)
    assert.deepEqual(response.body, {
      statusCode: 504,
      message: 'Gateway timeout',
    })
    assert.equal(asked, 1)
    assert.ok(took >= TIMEOUT_MS - 5 && took < TIMEOUT_MS + 2_000, `${took} ms`)
  }
)

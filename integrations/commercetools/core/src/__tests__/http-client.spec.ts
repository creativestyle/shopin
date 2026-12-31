import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ConfigService } from '@nestjs/config'
import { commercetoolsTimeoutMs, isCommercetoolsRead } from '../http-client'
import { ServerClientService } from '../server-client.service'
import { classifyCommercetoolsError } from '../errors'
import { createTokenClient } from '../token-client'
import type { Client } from '../client'

const API = 'https://api.example.test'
const AUTH = 'https://auth.example.test'

describe('isCommercetoolsRead', () => {
  const cases: [string, string, boolean][] = [
    ['GET', '/p/products', true],
    ['HEAD', '/p/carts/1', true],
    ['POST', '/p/products/search', true],
    ['POST', '/p/products/search?x=1', true],
    ['POST', '/p/me/carts/1', false],
    ['POST', '/p/me/orders', false],
    ['DELETE', '/p/carts/1', false],
  ]
  for (const [method, path, read] of cases) {
    it(`${method} ${path} is ${read ? 'a read' : 'a write'}`, () => {
      assert.equal(isCommercetoolsRead(API + path, { method }), read)
    })
  }
})

describe('commercetoolsTimeoutMs', () => {
  const id = '5a1c1f0e-6d0f-4b43-9a5e-0a5b3f4c2d11'
  const cases: [string, string, number][] = [
    ['GET', `/p/carts/${id}?expand=x`, 3_000],
    ['HEAD', '/p/in-store/key=eu/products/key=shirt', 3_000],
    ['GET', '/p/product-projections?where=id%3D"1"', 7_000],
    ['GET', '/p/in-store/key=eu/me/active-cart', 7_000],
    ['GET', `/p/orders/order-number=${id}`, 7_000],
    ['POST', '/p/products/search', 7_000],
    ['POST', `/p/carts/${id}`, 10_000],
    ['DELETE', `/p/carts/${id}?version=1`, 10_000],
    ['POST', '/p/me/orders', 10_000],
  ]
  for (const [method, path, ms] of cases) {
    it(`${method} ${path} gets ${ms} ms`, () => {
      assert.equal(commercetoolsTimeoutMs(API + path, { method }), ms)
    })
  }
})

describe('commercetools clients retry reads only', () => {
  const original = global.fetch
  afterEach(() => {
    global.fetch = original
    mock.restoreAll()
  })

  /** A platform that answers tokens and every API call 503. */
  function failingApi() {
    const calls = mock.fn(async (url: string) =>
      url.startsWith(AUTH)
        ? Response.json({ access_token: 'token', expires_in: 3600 })
        : Response.json({ statusCode: 503, message: 'down' }, { status: 503 })
    )
    global.fetch = calls as unknown as typeof fetch
    return () =>
      calls.mock.calls.filter((c) => c.arguments[0].startsWith(API)).length
  }

  const serverClient = () =>
    new ServerClientService({
      getOrThrow: (key: string) =>
        ({
          COMMERCETOOLS_CLIENT_ID: 'id',
          COMMERCETOOLS_CLIENT_SECRET: 'secret',
          COMMERCETOOLS_PROJECT_KEY: 'project',
          COMMERCETOOLS_API_URL: API,
          COMMERCETOOLS_AUTH_URL: AUTH,
        })[key],
    } as unknown as ConfigService).getClient()
  const shopperClient = () =>
    createTokenClient({ accessToken: 't', apiUrl: API, projectKey: 'project' })

  for (const [name, client] of [
    ['server', serverClient],
    ['shopper', shopperClient],
  ] as [string, () => Client][]) {
    it(`${name} client: a GET answered 503 is sent three times`, async () => {
      const apiCalls = failingApi()
      await assert.rejects(client().products().get().execute())
      assert.equal(apiCalls(), 3)
    })

    it(`${name} client: a cart update answered 503 is sent once`, async () => {
      const apiCalls = failingApi()
      await assert.rejects(
        client()
          .carts()
          .withId({ ID: '1' })
          .post({ body: { version: 1, actions: [] } })
          .execute()
      )
      assert.equal(apiCalls(), 1)
    })
  }

  it('server client: a token request answered 503 is sent again, and the call goes through', async () => {
    let tokenAnswers = 0
    const calls = mock.fn(async (url: string) => {
      if (!url.startsWith(AUTH)) {
        return Response.json({ results: [] })
      }
      return ++tokenAnswers < 3
        ? new Response(null, { status: 503 })
        : Response.json({ access_token: 'token', expires_in: 3600 })
    })
    global.fetch = calls as unknown as typeof fetch

    await serverClient().products().get().execute()

    assert.equal(tokenAnswers, 3)
  })

  /** The status and the kind of the error a read by id ends with when every host gives this answer */
  async function failure(client: Client, body: string | null, status: number) {
    global.fetch = (async () => new Response(body, { status })) as typeof fetch
    const request = client.carts().withId({ ID: '1' })
    const error: unknown = await (body ? request.get() : request.head())
      .execute()
      .then(
        () => assert.fail('expected the call to fail'),
        (e: unknown) => e
      )
    const { statusCode } = error as { statusCode?: number }
    return [statusCode, classifyCommercetoolsError(error)]
  }
  const HTML = '<html>proxy</html>'
  const GONE = '{"message":"gone","errors":[{"code":"ResourceNotFound"}]}'
  const badGateway = [undefined, 'bad-gateway']

  for (const [name, client, body, status, expected] of [
    ['an HTML 400 is no refusal', shopperClient, HTML, 400, badGateway],
    ['an HTML 404 is no missing cart', shopperClient, HTML, 404, badGateway],
    ['a token host’s HTML 503', serverClient, HTML, 503, badGateway],
    ['a JSON 404', shopperClient, GONE, 404, [404, 'not-found']],
    ['a HEAD’s 404', shopperClient, null, 404, [404, undefined]],
  ] as const) {
    it(`${name}: ${expected.map(String).join(', ')}`, async () => {
      assert.deepEqual(await failure(client(), body, status), expected)
    })
  }
})

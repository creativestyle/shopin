import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ConfigService } from '@nestjs/config'
import { isCommercetoolsRead } from '../http-client'
import { ServerClientService } from '../server-client.service'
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
})

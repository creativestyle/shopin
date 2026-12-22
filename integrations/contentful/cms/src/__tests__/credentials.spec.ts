import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { ClientError } from 'graphql-request'
import { createGraphQLClient } from '../client/graphql-client.module'
import { ContentfulGraphQLClientService } from '../client/contentful-graphql-client.service'
import { ContentfulCredentialsCheck } from '../contentful-service-provider'

const tokens = { space: 'space', environment: 'master', accessToken: 'token' }
const provider = () =>
  new ContentfulCredentialsCheck(
    new ContentfulGraphQLClientService(createGraphQLClient(tokens), tokens)
  )

describe("Contentful's check at start", () => {
  afterEach(() => mock.restoreAll())

  it('fails when Contentful rejects the token', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json(
        { errors: [{ message: 'access token invalid' }] },
        { status: 401 }
      )
    )
    assert.equal(await provider().check(), false)
  })

  it('passes when Contentful answers', async () => {
    const error = mock.method(Logger.prototype, 'error', () => {})
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ data: { __type: { name: 'Page' } } })
    )
    assert.equal(await provider().check(), true)
    assert.equal(error.mock.callCount(), 0)
  })

  it('names the demo-data command when the space has no SHOPin content types', async () => {
    const error = mock.method(Logger.prototype, 'error', () => {})
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ data: { __type: null } })
    )
    assert.equal(await provider().check(), true)
    assert.match(
      String(error.mock.calls[0]?.arguments[0]),
      /npm run demo-data -w @integrations\/contentful-demo/
    )
  })

  it('passes with a warning when no answer comes', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    mock.method(globalThis, 'fetch', () =>
      Promise.reject(new TypeError('fetch failed'))
    )
    assert.equal(await provider().check(), true)
    assert.equal(warn.mock.callCount(), 1)
  })

  it('logs a failed check with its error, keeping the error text out of the message', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    const failure = new Error('Jane Doe, +49 170 1234567: request failed')
    mock.method(globalThis, 'fetch', () => Promise.reject(failure))
    assert.equal(await provider().check(), true)
    assert.deepEqual(warn.mock.calls[0].arguments, [
      { err: failure },
      'Could not check the Contentful credentials at start',
    ])
  })

  it('logs a client error as err, which the logger reduces, and no request text in the message', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ errors: [{ message: 'down' }] }, { status: 500 })
    )
    assert.equal(await provider().check(), true)
    const [logged, message] = warn.mock.calls[0].arguments
    assert.ok(logged.err instanceof ClientError)
    assert.deepEqual(Object.keys(logged), ['err'])
    assert.equal(message, 'Could not check the Contentful credentials at start')
  })
})

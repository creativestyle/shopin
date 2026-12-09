import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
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
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ data: { __typename: 'Query' } })
    )
    assert.equal(await provider().check(), true)
  })

  it('passes with a warning when no answer comes', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    mock.method(globalThis, 'fetch', () =>
      Promise.reject(new TypeError('fetch failed'))
    )
    assert.equal(await provider().check(), true)
    assert.equal(warn.mock.callCount(), 1)
  })
})

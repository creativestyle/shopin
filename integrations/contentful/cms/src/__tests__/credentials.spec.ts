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
  const original = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = original
    jest.restoreAllMocks()
  })

  it('fails when Contentful rejects the token', async () => {
    globalThis.fetch = jest.fn(async () =>
      Response.json(
        { errors: [{ message: 'access token invalid' }] },
        { status: 401 }
      )
    )
    expect(await provider().check()).toBe(false)
  })

  it('passes when Contentful answers', async () => {
    globalThis.fetch = jest.fn(async () =>
      Response.json({ data: { __typename: 'Query' } })
    )
    expect(await provider().check()).toBe(true)
  })

  it('passes with a warning when no answer comes', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    globalThis.fetch = jest.fn(() =>
      Promise.reject(new TypeError('fetch failed'))
    )
    expect(await provider().check()).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

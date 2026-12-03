import { Logger } from '@nestjs/common'
import { CommercetoolsClientToken, requestClientToken } from '../client-token'

const config = {
  getOrThrow: <T>(name: string) =>
    ({
      COMMERCETOOLS_CLIENT_ID: 'id',
      COMMERCETOOLS_CLIENT_SECRET: 'secret',
      COMMERCETOOLS_AUTH_URL: 'https://auth.example',
    })[name] as T,
}
const answering = (status: number, body: unknown = {}) =>
  jest.fn(async () => ({
    ok: status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch

describe("the API client's token at start", () => {
  let warn: jest.SpyInstance
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
  })
  afterEach(() => warn.mockRestore())

  it.each([401, 400])(
    'a %i is a rejection of the credentials',
    async (status) => {
      expect(
        await requestClientToken(
          config,
          answering(status, { error: 'invalid_client' })
        )
      ).toBe('rejected')
    }
  )

  it('an accepted client answers its scope', async () => {
    const fetchToken = answering(200, { scope: 'view_products:shop' })
    expect(await requestClientToken(config, fetchToken)).toEqual({
      scope: 'view_products:shop',
    })
    expect(fetchToken).toHaveBeenCalledWith(
      'https://auth.example/oauth/token',
      expect.objectContaining({
        body: 'grant_type=client_credentials',
        signal: expect.any(AbortSignal),
      })
    )
  })

  it('no answer is no rejection: a network error or a server error is a warning', async () => {
    const failing = jest.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await requestClientToken(config, failing)).toBeUndefined()
    expect(await requestClientToken(config, answering(503))).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(2)
  })
})

describe('the start-up check commerce and sign-in share', () => {
  afterEach(() => jest.restoreAllMocks())

  it('asks commercetools once, for every part that checks', async () => {
    const fetchToken = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({ scope: 'view_products:shop' }))
    const token = new CommercetoolsClientToken(config as never)
    expect(await Promise.all([token.check(), token.check()])).toEqual([
      true,
      true,
    ])
    expect(fetchToken).toHaveBeenCalledTimes(1)
  })

  it('fails when commercetools rejects the API client', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        Response.json({ error: 'invalid_client' }, { status: 401 })
      )
    expect(await new CommercetoolsClientToken(config as never).check()).toBe(
      false
    )
  })
})

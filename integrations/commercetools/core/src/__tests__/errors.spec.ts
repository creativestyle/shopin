import { ClientBuilder } from '@commercetools/ts-client'
import { createApiBuilderFromCtpClient } from '@commercetools/platform-sdk'
import { classifyCommercetoolsError } from '../errors'

/** What a commercetools call throws when the HTTP call ends the way `fetch` does here. */
async function clientError(
  fetch: () => Promise<Response>,
  { tokenHost }: { tokenHost?: () => Promise<Response> } = {}
): Promise<unknown> {
  const builder = tokenHost
    ? new ClientBuilder().withClientCredentialsFlow({
        host: 'https://auth.example.test',
        projectKey: 'project',
        credentials: { clientId: 'id', clientSecret: 'secret' },
        httpClient: tokenHost,
      })
    : new ClientBuilder()
  const client = builder
    .withHttpMiddleware({
      host: 'https://api.example.test',
      httpClient: fetch as never,
    })
    .build()
  return createApiBuilderFromCtpClient(client)
    .withProjectKey({ projectKey: 'project' })
    .products()
    .search()
    .post({ body: {} })
    .execute()
    .then(() => {
      throw new Error('expected the call to fail')
    })
    .catch((error: unknown) => error)
}

const answer =
  (status: number, body: object = {}) =>
  () =>
    Promise.resolve(
      new Response(JSON.stringify({ statusCode: status, ...body }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    )

describe('classifyCommercetoolsError', () => {
  it.each([
    [409, 'conflict'],
    [500, 'bad-gateway'],
    [502, 'bad-gateway'],
    [503, 'unavailable'],
    [504, 'timeout'],
  ])('reads a %i answer as %s', async (status, kind) => {
    expect(classifyCommercetoolsError(await clientError(answer(status)))).toBe(
      kind
    )
  })

  it('reads a missing resource as not found', async () => {
    const error = await clientError(
      answer(404, {
        errors: [
          {
            code: 'ResourceNotFound',
            message: "The Resource with key 'does-not-exist' was not found.",
          },
        ],
      })
    )

    expect(classifyCommercetoolsError(error)).toBe('not-found')
  })

  it('leaves a 404 for a wrong project key alone, so it stays a 500', async () => {
    const error = await clientError(
      answer(404, { errors: [{ code: 'General', message: 'Not found' }] })
    )

    expect(classifyCommercetoolsError(error)).toBeUndefined()
  })

  it('reads an unreachable platform as unavailable', async () => {
    const error = await clientError(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    expect(classifyCommercetoolsError(error)).toBe('unavailable')
  })

  it('reads an aborted call as a timeout', async () => {
    const error = await clientError(() =>
      Promise.reject(
        new DOMException('The operation timed out.', 'TimeoutError')
      )
    )

    expect(classifyCommercetoolsError(error)).toBe('timeout')
  })

  // A proxy's HTML error page: the client fails to parse it before it reads the status (503 would otherwise
  // read as unavailable, so only the parse failure gives a bad gateway)
  const htmlPage = () =>
    Promise.resolve(
      new Response('<html><body>503 Service Unavailable</body></html>', {
        status: 503,
        headers: { 'Content-Type': 'text/html' },
      })
    )

  it('reads an HTML error page from the API host as a bad gateway', async () => {
    expect(classifyCommercetoolsError(await clientError(htmlPage))).toBe(
      'bad-gateway'
    )
  })

  it('reads an HTML error page from the token host as a bad gateway', async () => {
    const api = jest.fn()

    expect(
      classifyCommercetoolsError(
        await clientError(api, { tokenHost: htmlPage })
      )
    ).toBe('bad-gateway')
    expect(api).not.toHaveBeenCalled()
  })

  it('reads paging past the searchable range as a bad request', async () => {
    const error = await clientError(
      answer(400, {
        message:
          'Pagination cannot be used to fetch more than the first 10000 results.',
        errors: [
          {
            code: 'InvalidInput',
            message:
              'Pagination cannot be used to fetch more than the first 10000 results.',
          },
        ],
      })
    )

    expect(classifyCommercetoolsError(error)).toBe('bad-request')
  })

  it('leaves a rejection of our own bad call alone, so it stays a 500', async () => {
    const error = await clientError(
      answer(400, {
        errors: [{ code: 'InvalidOperation', message: 'Unknown action' }],
      })
    )

    expect(classifyCommercetoolsError(error)).toBeUndefined()
  })

  it.each([401, 403])(
    'leaves a %i to the session handling that relies on it',
    async (status) => {
      expect(
        classifyCommercetoolsError(await clientError(answer(status)))
      ).toBeUndefined()
    }
  )

  it('reads a rate limit as unavailable', async () => {
    expect(classifyCommercetoolsError(await clientError(answer(429)))).toBe(
      'unavailable'
    )
  })

  it('leaves an error with an empty `error` property alone', () => {
    expect(
      classifyCommercetoolsError(Object.assign(new Error('x'), { error: null }))
    ).toBeUndefined()
  })

  it('leaves errors that are not the platform’s alone', () => {
    expect(classifyCommercetoolsError(new Error('bug'))).toBeUndefined()
  })
})

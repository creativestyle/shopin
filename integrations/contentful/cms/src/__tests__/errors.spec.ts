import { integration } from '..'
import { GraphQLClient } from 'graphql-request'
import { classifyContentfulError } from '../errors'

/** What a Contentful query throws when its HTTP call ends the way `fetch` does here. */
async function queryError(fetch: () => Promise<Response>): Promise<unknown> {
  const client = new GraphQLClient('https://graphql.example.test/space', {
    fetch: fetch as never,
  })
  return client
    .request('{ pageCollection { total } }')
    .then(() => {
      throw new Error('expected the query to fail')
    })
    .catch((error: unknown) => error)
}

const answer =
  (status: number, body: object = { message: 'm' }) =>
  () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    )

describe('classifyContentfulError', () => {
  it.each([
    [500, 'bad-gateway'],
    [502, 'bad-gateway'],
    [503, 'unavailable'],
    [504, 'timeout'],
    [429, 'unavailable'],
  ])('reads a %i answer as %s', async (status, kind) => {
    expect(classifyContentfulError(await queryError(answer(status)))).toBe(kind)
  })

  it('reads an unreachable platform as unavailable', async () => {
    const error = await queryError(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    expect(classifyContentfulError(error)).toBe('unavailable')
  })

  it('reads an aborted call as a timeout', async () => {
    const error = await queryError(() =>
      Promise.reject(
        new DOMException('The operation timed out.', 'TimeoutError')
      )
    )

    expect(classifyContentfulError(error)).toBe('timeout')
  })

  it('leaves a query our own code got wrong, so it stays a 500', async () => {
    const error = await queryError(
      answer(200, { errors: [{ message: 'Cannot query field "x"' }] })
    )

    expect(classifyContentfulError(error)).toBeUndefined()
  })

  it('reads a 200 answer that is not GraphQL as a bad gateway', async () => {
    const error = await queryError(() =>
      Promise.resolve(
        new Response('<html><body>Maintenance</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      )
    )

    expect(classifyContentfulError(error)).toBe('bad-gateway')
  })

  it('reads a JSON answer that does not parse as a bad gateway', async () => {
    const error = await queryError(() =>
      Promise.resolve(
        new Response('{"data": {', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    )

    expect(classifyContentfulError(error)).toBe('bad-gateway')
  })

  it.each([400, 401, 404])(
    'leaves a %i for a call our own code or config got wrong',
    async (status) => {
      expect(
        classifyContentfulError(await queryError(answer(status)))
      ).toBeUndefined()
    }
  )

  it('leaves our own TypeError alone', () => {
    expect(
      classifyContentfulError(new TypeError("Cannot read 'x' of undefined"))
    ).toBeUndefined()
  })
})

it('is the classifier the Contentful integration declares', () => {
  expect(integration.classifyError).toBe(classifyContentfulError)
})

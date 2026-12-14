import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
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
  for (const [status, kind] of [
    [500, 'bad-gateway'],
    [502, 'bad-gateway'],
    [503, 'unavailable'],
    [504, 'timeout'],
    [429, 'rate-limited'],
  ] as const) {
    it(`reads a ${status} answer as ${kind}`, async () => {
      assert.equal(
        classifyContentfulError(await queryError(answer(status))),
        kind
      )
    })
  }

  it('reads an unreachable platform as unavailable', async () => {
    const error = await queryError(() =>
      Promise.reject(new TypeError('fetch failed'))
    )

    assert.equal(classifyContentfulError(error), 'unavailable')
  })

  it('reads an aborted call as a timeout', async () => {
    const error = await queryError(() =>
      Promise.reject(
        new DOMException('The operation timed out.', 'TimeoutError')
      )
    )

    assert.equal(classifyContentfulError(error), 'timeout')
  })

  it('leaves a query our own code got wrong, so it stays a 500', async () => {
    const error = await queryError(
      answer(200, { errors: [{ message: 'Cannot query field "x"' }] })
    )

    assert.equal(classifyContentfulError(error), undefined)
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

    assert.equal(classifyContentfulError(error), 'bad-gateway')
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

    assert.equal(classifyContentfulError(error), 'bad-gateway')
  })

  for (const status of [400, 401, 404]) {
    it(`leaves a ${status} for a call our own code or config got wrong`, async () => {
      assert.equal(
        classifyContentfulError(await queryError(answer(status))),
        undefined
      )
    })
  }

  it('leaves our own TypeError alone', () => {
    assert.equal(
      classifyContentfulError(new TypeError("Cannot read 'x' of undefined")),
      undefined
    )
  })
})

it('is the classifier the Contentful integration declares', () => {
  assert.equal(integration.classifyError, classifyContentfulError)
})

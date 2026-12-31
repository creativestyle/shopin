import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CommercetoolsCustomerLinkService } from '../services/customer-link.service'

const HOUR = 3_600_000
const session = (id: string, startedAt = Date.now() - HOUR) => ({
  id,
  startedAt,
  expiresAt: startedAt + 24 * HOUR,
})
const ctError = (statusCode: number, code: string) =>
  Object.assign(new Error(code), { statusCode, body: { errors: [{ code }] } })

type Draft = {
  container: string
  key: string
  value: unknown
  version?: number
}

/** Custom Objects as commercetools keeps them: a write at another version than the stored one is refused. */
function setup({ refuseVersionOnCreate = false } = {}) {
  const store = new Map<string, { version: number; value: unknown }>()
  const state = { readError: undefined as unknown, beforeWrite: () => {} }
  const writes: Draft[] = []
  const client = {
    customObjects: () => ({
      withContainerAndKey: ({
        container,
        key,
      }: {
        container: string
        key: string
      }) => ({
        get: () => ({
          execute: async () => {
            if (state.readError) {
              throw state.readError
            }
            const body = store.get(`${container}/${key}`)
            if (!body) {
              throw ctError(404, 'ResourceNotFound')
            }
            return { body: structuredClone(body) }
          },
        }),
      }),
      post: ({ body }: { body: Draft }) => ({
        execute: async () => {
          writes.push(body)
          state.beforeWrite()
          const id = `${body.container}/${body.key}`
          const stored = store.get(id)
          const wanted = stored
            ? stored.version
            : refuseVersionOnCreate
              ? undefined
              : 0
          if (body.version !== undefined && body.version !== wanted) {
            throw ctError(409, 'ConcurrentModification')
          }
          store.set(id, {
            version: (stored?.version ?? 0) + 1,
            value: structuredClone(body.value),
          })
        },
      }),
    }),
  }
  const service = new CommercetoolsCustomerLinkService({
    getClient: () => client,
  } as never)
  return { service, state, writes }
}

describe('commercetools list of ended sessions', () => {
  it('knows an ended session, and no other session or customer', async () => {
    const { service } = setup()
    const [ended, other] = [session('a'), session('b')]
    assert.equal(await service.isSessionEnded('c1', ended), false)

    await service.endSessions('c1', ended)

    assert.equal(await service.isSessionEnded('c1', ended), true)
    assert.equal(await service.isSessionEnded('c1', other), false)
    assert.equal(await service.isSessionEnded('c2', ended), false)
  })

  it('ends every session started until now, and none started later', async () => {
    const { service } = setup()

    await service.endSessions('c1')

    assert.equal(await service.isSessionEnded('c1', session('a')), true)
    const later = session('b', Date.now() + HOUR)
    assert.equal(await service.isSessionEnded('c1', later), false)
    // a sign-out afterwards keeps it
    await service.endSessions('c1', later)
    assert.equal(await service.isSessionEnded('c1', session('a')), true)
  })

  it('never moves the end of all sessions back, as a retry with an older time would', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 3 * HOUR })
    const { service } = setup()
    await service.endSessions('c1')
    t.mock.timers.setTime(HOUR)

    await service.endSessions('c1')

    const between = session('a', 2 * HOUR)
    assert.equal(await service.isSessionEnded('c1', between), true)
  })

  it('drops ids past their expiry at the next write', async () => {
    const { service, writes } = setup()
    await service.endSessions('c1', session('old', Date.now() - 48 * HOUR))
    const current = session('new')
    await service.endSessions('c1', current)

    assert.partialDeepStrictEqual(writes.at(-1), {
      value: { sessions: { new: current.expiresAt } },
    })
    assert.ok(!JSON.stringify(writes.at(-1)).includes('old'))
  })

  for (const first of [true, false]) {
    it(`keeps both of two sign-outs at once ${first ? 'on a new list' : 'on an existing one'}`, async () => {
      const { service, writes } = setup()
      if (!first) {
        await service.endSessions('c1', session('before'))
      }
      const [a, b] = [session('a'), session('b')]
      const before = writes.length
      await Promise.all([
        service.endSessions('c1', a),
        service.endSessions('c1', b),
      ])

      assert.equal(writes.length - before, 3, 'the later one was written twice')
      assert.equal(await service.isSessionEnded('c1', a), true)
      assert.equal(await service.isSessionEnded('c1', b), true)
    })
  }

  it('still creates the list should commercetools refuse a version on a new object', async () => {
    const { service } = setup({ refuseVersionOnCreate: true })
    await service.endSessions('c1', session('a'))
    assert.equal(await service.isSessionEnded('c1', session('a')), true)
  })

  it('gives up after three conflicts with the error, never a silent loss', async () => {
    const { service, state, writes } = setup()
    state.beforeWrite = () => {
      throw ctError(409, 'ConcurrentModification')
    }
    await assert.rejects(service.endSessions('c1', session('a')), {
      statusCode: 409,
    })
    assert.equal(writes.length, 3)
  })

  it('fails when the list cannot be read, and never answers "not ended"', async () => {
    const { service, state } = setup()
    state.readError = ctError(503, 'ServiceUnavailable')
    await assert.rejects(service.isSessionEnded('c1', session('a')), {
      statusCode: 503,
    })
  })
})

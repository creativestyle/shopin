import { describe, it, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { retryingFetch } from '../retry'

const ITEMS = 'https://api.example.test/items'
const read = retryingFetch(() => true)
const write = retryingFetch(() => false)

/** Lets pending promise work run; setImmediate is not faked. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** Answers each call with the next entry: a status (with headers) or an error to throw. */
function platform(
  answers: (number | [number, Record<string, string>] | Error)[]
) {
  const calls = mock.fn(async () => {
    const answer = answers.shift() ?? 200
    if (answer instanceof Error) {
      throw answer
    }
    const [status, headers] = Array.isArray(answer) ? answer : [answer]
    return new Response(null, { status, headers })
  })
  global.fetch = calls as unknown as typeof fetch
  return calls
}

/** Runs a call, moving the fake clock `ms` at a time until it settles. */
async function run(call: Promise<Response>, ms = 100) {
  let result: Response | unknown = 'pending'
  const done = call.then(
    (r) => (result = r),
    (e: unknown) => (result = e)
  )
  for (let i = 0; i < 50 && result === 'pending'; i++) {
    await settle()
    mock.timers.tick(ms)
  }
  await done
  return result
}

describe('retryingFetch', () => {
  const original = global.fetch
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
  afterEach(() => {
    global.fetch = original
    mock.timers.reset()
    mock.restoreAll()
  })

  for (const status of [502, 503]) {
    it(`retries a read twice on ${status}, then returns the last answer`, async () => {
      const calls = platform([status, status, status])
      const response = (await run(read(ITEMS))) as Response
      assert.equal(response.status, status)
      assert.equal(calls.mock.callCount(), 3)
    })
  }

  it('retries a read after a network error and returns the answer that follows', async () => {
    const calls = platform([new TypeError('fetch failed'), 200])
    assert.equal(((await run(read(ITEMS))) as Response).status, 200)
    assert.equal(calls.mock.callCount(), 2)
  })

  it('gives up on a read after two retries of a network error', async () => {
    const down = new TypeError('fetch failed')
    const calls = platform([down, down, down, down])
    assert.equal(await run(read(ITEMS)), down)
    assert.equal(calls.mock.callCount(), 3)
  })

  it('waits 100 ms, then 200 ms between attempts', async () => {
    const calls = platform([503, 503, 200])
    const call = read(ITEMS)
    await settle()
    mock.timers.tick(99)
    await settle()
    assert.equal(calls.mock.callCount(), 1)
    mock.timers.tick(1)
    await settle()
    assert.equal(calls.mock.callCount(), 2)
    mock.timers.tick(199)
    await settle()
    assert.equal(calls.mock.callCount(), 2)
    mock.timers.tick(1)
    assert.equal((await call).status, 200)
    assert.equal(calls.mock.callCount(), 3)
  })

  for (const status of [500, 504, 400, 404, 409]) {
    it(`does not retry a ${status}`, async () => {
      const calls = platform([status])
      assert.equal(((await run(read(ITEMS))) as Response).status, status)
      assert.equal(calls.mock.callCount(), 1)
    })
  }

  it('never retries a write', async () => {
    const calls = platform([503])
    assert.equal(((await run(write(ITEMS))) as Response).status, 503)
    assert.equal(calls.mock.callCount(), 1)
  })

  it('never retries a write after a network error', async () => {
    const calls = platform([new TypeError('fetch failed')])
    assert.ok((await run(write(ITEMS))) instanceof TypeError)
    assert.equal(calls.mock.callCount(), 1)
  })

  it('does not retry an aborted request', async () => {
    const calls = platform([new DOMException('timed out', 'TimeoutError')])
    const controller = new AbortController()
    controller.abort()
    await run(read(ITEMS, { signal: controller.signal }))
    assert.equal(calls.mock.callCount(), 1)
  })

  it('stops waiting when the request is aborted during the backoff', async () => {
    const calls = platform([503, 200])
    const controller = new AbortController()
    const call = read(ITEMS, { signal: controller.signal }).catch((e) => e)
    await settle()
    controller.abort(new Error('timeout'))
    assert.equal(((await call) as Error).message, 'timeout')
    assert.equal(calls.mock.callCount(), 1)
  })

  it('retries a 429 only after the seconds in Retry-After', async () => {
    const calls = platform([[429, { 'Retry-After': '2' }], 200])
    const call = read(ITEMS)
    await settle()
    mock.timers.tick(1999)
    await settle()
    assert.equal(calls.mock.callCount(), 1)
    mock.timers.tick(1)
    assert.equal((await call).status, 200)
    assert.equal(calls.mock.callCount(), 2)
  })

  it('reads Retry-After as an HTTP date', async () => {
    const at = new Date(Date.now() + 1000).toUTCString()
    const calls = platform([[429, { 'Retry-After': at }], 200])
    const call = read(ITEMS)
    await settle()
    mock.timers.tick(999)
    await settle()
    assert.equal(calls.mock.callCount(), 1)
    mock.timers.tick(1)
    assert.equal((await call).status, 200)
  })

  it('retries a 429 at once when its Retry-After date has passed', async () => {
    const at = new Date(Date.now() - 1000).toUTCString()
    const calls = platform([[429, { 'Retry-After': at }], 200])
    const call = read(ITEMS)
    await settle()
    mock.timers.tick(0)
    assert.equal((await call).status, 200)
    assert.equal(calls.mock.callCount(), 2)
  })

  it('reads the wait from the header it is told to', async () => {
    const reset = retryingFetch(() => true, 'x-ratelimit-reset')
    const calls = platform([[429, { 'X-RateLimit-Reset': '1' }], 200])
    const call = reset(ITEMS)
    await settle()
    mock.timers.tick(999)
    await settle()
    assert.equal(calls.mock.callCount(), 1)
    mock.timers.tick(1)
    assert.equal((await call).status, 200)
    assert.equal(calls.mock.callCount(), 2)
  })

  for (const [name, headers] of [
    ['without Retry-After', {}],
    ['whose Retry-After is over 2 s', { 'Retry-After': '3' }],
  ] as const) {
    it(`returns a 429 ${name} at once`, async () => {
      const calls = platform([[429, headers]])
      assert.equal(((await run(read(ITEMS))) as Response).status, 429)
      assert.equal(calls.mock.callCount(), 1)
    })
  }
})

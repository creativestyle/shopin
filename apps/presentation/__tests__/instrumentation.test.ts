/**
 * @jest-environment node
 */
import { startTracing } from '@core/logger-config/tracing'
import { logger } from '@/lib/logger'
import {
  BFF_READ_TIMEOUT_MS,
  BFF_WRITE_TIMEOUT_MS,
} from '@/lib/bff/core/bff-fetch'
import { register } from '../instrumentation'

jest.mock('@core/logger-config/tracing', () => ({ startTracing: jest.fn() }))

const original = { ...process.env }
const originalFetch = globalThis.fetch
let exit: jest.SpyInstance
let fatal: jest.SpyInstance

beforeEach(() => {
  process.env.NEXT_RUNTIME = 'nodejs'
  exit = jest
    .spyOn(process, 'exit')
    .mockImplementation(() => undefined as never)
  fatal = jest.spyOn(logger, 'fatal').mockImplementation(() => undefined)
})

afterEach(() => {
  process.env = { ...original }
  globalThis.fetch = originalFetch
  jest.restoreAllMocks()
})

it('stops the server on an invalid SITE_URLS, naming the entry', async () => {
  process.env.SITE_URLS = 'not a url'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining(
      'SITE_URLS entry "not a url" is not an absolute URL'
    )
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('stops the server on an invalid FRONTEND_URL without SITE_URLS, naming it', async () => {
  delete process.env.SITE_URLS
  process.env.FRONTEND_URL = 'not a url'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('FRONTEND_URL "not a url" is not an absolute URL')
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('MAINTENANCE_MODE')
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('starts on valid settings', async () => {
  process.env.SITE_URLS = 'https://shop.example'
  await register()
  expect(exit).not.toHaveBeenCalled()
})

it('checks nothing outside the Node runtime', async () => {
  process.env.NEXT_RUNTIME = 'edge'
  process.env.SITE_URLS = 'not a url'
  await register()
  expect(exit).not.toHaveBeenCalled()
})

describe('with tracing on', () => {
  const shutdown = jest.fn().mockResolvedValue(undefined)
  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE
    jest.mocked(startTracing).mockReturnValue(shutdown)
  })

  it('flushes the spans on SIGTERM', async () => {
    const before = process.listeners('SIGTERM')
    await register()
    const added = process
      .listeners('SIGTERM')
      .filter((l) => !before.includes(l))

    expect(added).toHaveLength(1)
    added[0]!('SIGTERM')
    expect(shutdown).toHaveBeenCalledTimes(1)
    process.removeListener('SIGTERM', added[0]!)
  })
})

it('listens for no signal with tracing off', async () => {
  delete process.env.MAINTENANCE_MODE
  jest.mocked(startTracing).mockReturnValue(undefined)
  const before = process.listenerCount('SIGTERM')

  await register()

  expect(process.listenerCount('SIGTERM')).toBe(before)
})

describe('the limit on every fetch', () => {
  /** One controller per AbortSignal.timeout, by its ms: aborting it lets that time run out. */
  let timeouts: Map<number, AbortController>
  const native = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
  const sentSignal = () => native.mock.lastCall?.[1]?.signal

  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE
    timeouts = new Map()
    jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      timeouts.set(ms, controller)
      return controller.signal
    })
    native.mockReset().mockImplementation(async () => new Response('{}'))
    globalThis.fetch = native
  })

  it('ends a call without a signal, later than any timeout of our own', async () => {
    await register()
    await fetch('http://bff/nav')

    const [[ms, limit]] = [...timeouts]
    expect(ms).toBeGreaterThan(
      Math.max(BFF_READ_TIMEOUT_MS, BFF_WRITE_TIMEOUT_MS)
    )
    expect(sentSignal()?.aborted).toBe(false)
    limit.abort()
    expect(sentSignal()?.aborted).toBe(true)
  })

  it.each([
    [
      'in the options',
      (signal: AbortSignal) => fetch('http://bff', { signal }),
    ],
    [
      'on a Request',
      (signal: AbortSignal) => fetch(new Request('http://bff', { signal })),
    ],
  ])("ends on the caller's own signal %s first", async (_where, call) => {
    await register()
    const own = new AbortController()
    await call(own.signal)

    const left = new Error('left the page')
    own.abort(left)
    expect(sentSignal()?.reason).toBe(left)
  })

  it('wraps nothing outside the Node runtime', async () => {
    process.env.NEXT_RUNTIME = 'edge'
    await register()
    expect(globalThis.fetch).toBe(native)
  })
})

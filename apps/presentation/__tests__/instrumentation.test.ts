/**
 * @jest-environment node
 */
import { unsubscribe } from 'node:diagnostics_channel'
import { once } from 'node:events'
import {
  Agent,
  createServer,
  get,
  type RequestListener,
  type Server,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { buffer, text } from 'node:stream/consumers'
import { startTracing } from '@core/logger-config/tracing'
import { logger } from '@/lib/logger'
import {
  BFF_READ_TIMEOUT_MS,
  BFF_WRITE_TIMEOUT_MS,
} from '@/lib/bff/core/bff-fetch'
import { register } from '../instrumentation'

jest.mock('@core/logger-config/tracing', () => ({ startTracing: jest.fn() }))

const mockSubscribed: Parameters<typeof unsubscribe>[] = []
jest.mock('node:diagnostics_channel', () => {
  const actual = jest.requireActual('node:diagnostics_channel')
  return {
    ...actual,
    subscribe: (...args: (typeof mockSubscribed)[number]) => {
      mockSubscribed.push(args)
      actual.subscribe(...args)
    },
  }
})

const original = { ...process.env }
const before = process.listeners('SIGTERM')
const added = () =>
  process.listeners('SIGTERM').filter((l) => !before.includes(l))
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
  added().forEach((l) => process.removeListener('SIGTERM', l))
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

describe('on SIGTERM', () => {
  let server: Server | undefined
  let warn: jest.SpyInstance

  /** Registers with tracing on or off, then runs the one handler it added. */
  async function stop(flush?: () => Promise<void>) {
    jest.mocked(startTracing).mockReturnValue(flush)
    await register()
    expect(added()).toHaveLength(1)
    added()[0]!('SIGTERM')
  }

  /** What Next does once its server is closed; typed so that the lines after it count as reachable. */
  const leave = (code: number): void => process.exit(code)
  const nextTurn = () => new Promise((resolve) => setImmediate(resolve))

  /** A server and requests to it, each on its own keep-alive connection. */
  async function serve(listener: RequestListener) {
    server = createServer(listener).listen(0)
    // Longer than a test may take: only the handler can close the connection in time
    server.keepAliveTimeout = 60_000
    await once(server, 'listening')
    const { port } = server.address() as AddressInfo
    const request = (path = '/') =>
      get({ port, path, agent: new Agent({ keepAlive: true }) })
    return { server, request }
  }

  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE
    // The drain timer only; the http server needs the real ones
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] })
    warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    // The channels belong to the process: a subscription left behind would act on the next test's server
    mockSubscribed.splice(0).forEach((args) => unsubscribe(...args))
    server?.close()
    server?.closeAllConnections()
    server = undefined
    jest.useRealTimers()
  })

  it('flushes at the exit, after the last request is recorded, and exits once it is sent', async () => {
    const steps: string[] = []
    const sent = Promise.withResolvers<void>()
    await stop(() => {
      steps.push('flush')
      return sent.promise
    })
    await nextTurn()
    expect(steps).toEqual([])

    // As the request metric does after a response's close
    setImmediate(() => steps.push('recorded'))
    leave(143)
    await nextTurn()
    expect(steps).toEqual(['recorded', 'flush'])
    expect(exit).not.toHaveBeenCalled()

    sent.resolve()
    await nextTurn()
    expect(exit).toHaveBeenCalledWith(143)
  })

  it('exits 3 seconds after the drain time when the flush hangs', async () => {
    const flush = jest.fn(() => new Promise<void>(() => {}))
    await stop(flush)

    jest.advanceTimersByTime(10_000)
    await nextTurn()
    expect(flush).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(2_999)
    expect(exit).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(exit).toHaveBeenCalledWith(143)
  })

  it('keeps the first exit code and flushes once when a second exit follows', async () => {
    const flush = jest.fn().mockResolvedValue(undefined)
    await stop(flush)

    leave(143)
    leave(1)
    await nextTurn()

    expect(flush).toHaveBeenCalledTimes(1)
    expect(exit.mock.calls).toEqual([[143]])
  })

  it('exits at once with tracing off', async () => {
    await stop()
    leave(143)
    expect(exit).toHaveBeenCalledWith(143)
  })

  it('exits once the drain time is over, not before, and says so', async () => {
    await stop()

    jest.advanceTimersByTime(9_999)
    expect(exit).not.toHaveBeenCalled()

    jest.advanceTimersByTime(1)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Drain time'))
    expect(exit).toHaveBeenCalledWith(143)
  })

  it('tells the client of a later request to close the connection', async () => {
    const { request } = await serve((_req, res) => res.end())
    await stop()

    const [response] = await once(request(), 'response')

    expect(response.headers.connection).toBe('close')
  })

  it('completes a request in flight, then closes its connection', async () => {
    const arrived = Promise.withResolvers<() => void>()
    const { server, request } = await serve((_req, res) => {
      res.write('first half, ')
      arrived.resolve(() => res.end('second half'))
    })
    const answer = once(request(), 'response')
    const finish = await arrived.promise
    const closed = once(server, 'close')
    // As Next's own handler does: it waits for the open connections
    server.close()
    await stop()

    finish()

    const [response] = await answer
    expect(await text(response)).toBe('first half, second half')
    await closed
  })

  it('sends a large response whole while another request finishes', async () => {
    // More than the socket buffers hold: most of it is unsent until the client reads
    const size = 20 * 1024 * 1024
    const smallClosed = Promise.withResolvers<void>()
    const { request } = await serve((req, res) => {
      if (req.url === '/large') {
        res.end(Buffer.alloc(size))
        return
      }
      req.socket.once('close', () => smallClosed.resolve())
      res.end()
    })
    await stop()

    const [large] = await once(request('/large'), 'response')
    const [small] = await once(request('/small'), 'response')
    small.resume()
    await smallClosed.promise

    expect((await buffer(large)).length).toBe(size)
  })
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

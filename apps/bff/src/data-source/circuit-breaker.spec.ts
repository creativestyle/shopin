import { Logger, ServiceUnavailableException } from '@nestjs/common'
import type { PortErrorKind } from '@core/integration-kit'
import { portError } from './port-errors'
import {
  BREAKER_FAILURES,
  BREAKER_RESET_MS,
  CircuitBreaker,
  createBreakers,
} from './circuit-breaker'

/** A platform answering each call with `answer()`, behind a breaker on a clock the test moves. */
function setUp() {
  let time = 0
  let answer: () => Promise<string> = async () => 'ok'
  const call = jest.fn(() => answer())
  const breaker = new CircuitBreaker('cms "vendor"', () => time)
  const service = breaker
    .guard({ getServices: () => ({ pageService: { getPage: call } }) }, 'cms')
    .getServices().pageService
  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation()
  const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
  return {
    service,
    call,
    log,
    warn,
    answer: (next: () => Promise<string>) => (answer = next),
    wait: (ms: number) => (time += ms),
    fail: async (times: number) => {
      for (let i = 0; i < times; i++) {
        await service.getPage().catch(() => undefined)
      }
    },
  }
}
/** A platform call failing with `kind`, as the integration's classifier reads it. */
const failing = (kind: PortErrorKind) => async (): Promise<string> => {
  throw portError(kind, new Error('platform'))
}
const down = failing('unavailable')

describe('CircuitBreaker', () => {
  afterEach(() => jest.restoreAllMocks())

  it.each(['bad-gateway', 'unavailable', 'timeout'] as const)(
    'opens after BREAKER_FAILURES platform failures (%s) in a row, logging it once',
    async (kind) => {
      const { service, call, answer, fail, warn } = setUp()
      answer(failing(kind))
      await fail(BREAKER_FAILURES - 1)
      expect(warn).not.toHaveBeenCalled()
      await fail(1)

      expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toContain('cms "vendor" open')
      await expect(service.getPage()).rejects.toMatchObject({
        status: 503,
        response: { code: 'cms-unavailable' },
      })
    }
  )

  it('answers at once while open: the platform is not called', async () => {
    const { service, call, answer, fail, wait } = setUp()
    answer(down)
    await fail(BREAKER_FAILURES)
    answer(async () => 'ok')
    wait(BREAKER_RESET_MS - 1)

    await expect(service.getPage()).rejects.toMatchObject({ status: 503 })
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES)
  })

  it('lets one call through after the reset time, and closes on its success', async () => {
    const { service, call, answer, fail, wait, log } = setUp()
    answer(down)
    await fail(BREAKER_FAILURES)
    answer(async () => 'ok')
    wait(BREAKER_RESET_MS)

    await expect(service.getPage()).resolves.toBe('ok')
    await expect(service.getPage()).resolves.toBe('ok')
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES + 2)
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      'cms "vendor" half-open: one call tries the platform',
      'cms "vendor" closed: the platform answers again',
    ])
  })

  it('answers the other calls at once while the one call is trying', async () => {
    const { service, call, answer, fail, wait } = setUp()
    answer(down)
    await fail(BREAKER_FAILURES)
    wait(BREAKER_RESET_MS)
    let finish: (value: string) => void = () => undefined
    answer(() => new Promise((resolve) => (finish = resolve)))

    const trying = service.getPage()
    await expect(service.getPage()).rejects.toMatchObject({ status: 503 })
    finish('ok')

    await expect(trying).resolves.toBe('ok')
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES + 1)
  })

  it('lets only the one call settle the trial, not a call that was in flight before it opened', async () => {
    const { service, call, answer, fail, wait, log } = setUp()
    let failStale: (error: unknown) => void = () => undefined
    answer(() => new Promise((_, reject) => (failStale = reject)))
    const stale = service.getPage().catch(() => undefined)
    answer(down)
    await fail(BREAKER_FAILURES)
    wait(BREAKER_RESET_MS)
    let finish: (value: string) => void = () => undefined
    answer(() => new Promise((resolve) => (finish = resolve)))
    const trying = service.getPage()

    failStale(portError('unavailable', new Error('platform')))
    await stale
    await expect(service.getPage()).rejects.toMatchObject({ status: 503 })
    finish('ok')

    await expect(trying).resolves.toBe('ok')
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES + 2)
    expect(log.mock.calls.at(-1)![0]).toContain('closed')
  })

  it('stays open when a call that was in flight before it opened succeeds', async () => {
    const { service, call, answer, fail } = setUp()
    let finishStale: (value: string) => void = () => undefined
    answer(() => new Promise((resolve) => (finishStale = resolve)))
    const stale = service.getPage()
    answer(down)
    await fail(BREAKER_FAILURES)

    finishStale('ok')
    await stale

    await expect(service.getPage()).rejects.toMatchObject({ status: 503 })
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES + 1)
  })

  it('opens again when the one call fails', async () => {
    const { service, call, answer, fail, wait, warn } = setUp()
    answer(down)
    await fail(BREAKER_FAILURES)
    wait(BREAKER_RESET_MS)
    await fail(1)

    await expect(service.getPage()).rejects.toMatchObject({ status: 503 })
    expect(call).toHaveBeenCalledTimes(BREAKER_FAILURES + 1)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a refusal (404)', failing('not-found')],
    ['a conflict (409)', failing('conflict')],
    ['a rate limit', failing('rate-limited')],
    [
      "an integration's own 503 (no platform call)",
      async (): Promise<string> => {
        throw new ServiceUnavailableException('no preview token')
      },
    ],
  ])(
    'does not count %s, and an answer starts the count again',
    async (_, refusal) => {
      const { call, answer, fail } = setUp()
      answer(down)
      await fail(BREAKER_FAILURES - 1)
      answer(refusal)
      await fail(1)
      answer(down)
      await fail(BREAKER_FAILURES - 1)

      expect(call).toHaveBeenCalledTimes(2 * BREAKER_FAILURES - 1)
    }
  )
})

describe('createBreakers', () => {
  it('gives each integration with a classifier its own breaker, and none to one without', () => {
    const integration = (category: string, classifyError?: () => undefined) =>
      ({
        id: 'vendor',
        integration: { descriptor: { category }, classifyError },
      }) as never
    const cms = integration('cms', () => undefined)
    const search = integration('search', () => undefined)
    const mock = integration('psp')

    const breakers = createBreakers([cms, search, mock])

    expect([...breakers.keys()]).toEqual([cms, search])
    expect(breakers.get(cms)).not.toBe(breakers.get(search))
  })
})

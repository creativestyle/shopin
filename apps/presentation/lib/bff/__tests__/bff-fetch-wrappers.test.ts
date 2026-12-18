import { useBffFetchClient } from '../core/bff-fetch-client'
import { createBffFetchServer } from '../core/bff-fetch-server'
import { createBffFetchWithCookies } from '../core/bff-fetch-server-with-cookies'
import { BffUnreachableError } from '../utils/bff-unreachable-error'
import * as BffFetchModule from '../core/bff-fetch'
import { logger } from '../../logger'

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useMemo: (fn: () => unknown) => fn(),
}))

jest.mock('../core/bff-fetch', () => ({
  bffFetch: jest.fn(() => Promise.resolve({ ok: true })),
}))

jest.mock('../../logger', () => ({
  logger: { error: jest.fn() },
}))

jest.mock('next-intl', () => ({
  useLocale: () => 'en-US',
}))

jest.mock('next/navigation', () => ({
  usePathname: () => '/en-US/nav/path',
}))

jest.mock('../core/bff-utils-client', () => ({
  getBffClientUrl: () => 'https://client-bff',
}))

jest.mock('next-intl/server', () => ({
  getLocale: () => Promise.resolve('de-DE'),
}))

jest.mock('../core/bff-utils-server', () => ({
  getBffServerUrl: () => Promise.resolve('http://server-bff'),
}))

// getRequestLogger() of a marked request: the logger child that binds synthetic: true
const mockMarkedLogger = { error: jest.fn() }
let mockSynthetic = false
jest.mock('../../logger/logger-context', () => ({
  getCorrelationId: () => Promise.resolve('corr-1'),
  isSyntheticRequest: () => Promise.resolve(mockSynthetic),
  getRequestLogger: async () =>
    mockSynthetic ? mockMarkedLogger : jest.requireMock('../../logger').logger,
}))

describe('bff fetch wrappers', () => {
  it('client wrapper calls bffFetch with client url, locale, and correlation ID', async () => {
    const client = useBffFetchClient()
    await client.fetch('nav/path', { method: 'GET' })
    expect(BffFetchModule.bffFetch).toHaveBeenCalledWith(
      'https://client-bff',
      'nav/path',
      expect.objectContaining({ method: 'GET' }),
      'en-US',
      expect.any(String)
    )
  })

  it('server wrapper calls bffFetch with server url and server locale', async () => {
    const server = await createBffFetchServer()
    await server.fetch('nav/path', { method: 'POST' })
    expect(BffFetchModule.bffFetch).toHaveBeenCalledWith(
      'http://server-bff',
      'nav/path',
      expect.objectContaining({ method: 'POST' }),
      'de-DE'
    )
  })

  it('server wrapper logs and rethrows when bffFetch throws (network error)', async () => {
    const networkError = new Error('Connection refused')
    ;(BffFetchModule.bffFetch as jest.Mock).mockRejectedValueOnce(networkError)

    const server = await createBffFetchServer()
    await expect(server.fetch('navigation/getNavigation')).rejects.toThrow(
      'Connection refused'
    )

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      {
        path: 'navigation/getNavigation',
        bffUrl: 'http://server-bff',
        code: undefined,
        error: 'Connection refused',
      },
      'BFF request failed'
    )
  })

  it('per-user server wrapper throws BffUnreachableError when the BFF refuses the connection', async () => {
    const refused = new TypeError('fetch failed', {
      cause: { code: 'ECONNREFUSED' },
    })
    ;(BffFetchModule.bffFetch as jest.Mock).mockRejectedValueOnce(refused)

    const server = await createBffFetchWithCookies([])
    const thrown = await server.fetch('cart').catch((e: unknown) => e)

    expect(thrown).toBeInstanceOf(BffUnreachableError)
    expect((thrown as BffUnreachableError).code).toBe('ECONNREFUSED')
    expect((thrown as BffUnreachableError).cause).toBe(refused)
  })

  it.each([true, false])(
    'per-user server wrapper logs an unreachable BFF to the request logger (marked %p)',
    async (synthetic) => {
      mockSynthetic = synthetic
      jest
        .mocked(BffFetchModule.bffFetch)
        .mockRejectedValueOnce(
          new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
        )
      const server = await createBffFetchWithCookies([])
      await server.fetch('cart').catch(() => {})
      expect(
        (synthetic ? mockMarkedLogger : logger).error
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({ path: 'cart' }),
        'BFF unreachable'
      )
    }
  )
})

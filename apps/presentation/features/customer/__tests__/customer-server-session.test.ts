/**
 * @jest-environment node
 */
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/bff/core/bff-fetch-server-with-cookies', () => ({
  createBffFetchWithCookies: jest.fn(),
}))
jest.mock('@core/logger-config/request-record', () => ({
  markDegraded: jest.fn(),
}))
const mockLogger = { warn: jest.fn() }
jest.mock('@/lib/logger', () => ({ getRequestLogger: async () => mockLogger }))
// Not the wiring setup wrote for this checkout: each test below runs as the shop and as the demo
let mockDemo: unknown = null
jest.mock('@/lib/demo.generated', () => ({
  get demo() {
    return mockDemo
  },
}))

import { markDegraded } from '@core/logger-config/request-record'
import { cookies } from 'next/headers'
import { createBffFetchWithCookies } from '@/lib/bff/core/bff-fetch-server-with-cookies'
import { getServerSession } from '../customer-server-session'

// The session cookie: `<access expiry in seconds>_<auth integration that wrote it>.<encrypted session>`
const LIVE = `${Math.floor(Date.now() / 1000) + 3600}_acme.sealed`
const EXPIRED = `${Math.floor(Date.now() / 1000) - 60}_acme.sealed`
const OTHER_AUTH = `${Math.floor(Date.now() / 1000) + 3600}_other.sealed`

const fetchMock = jest.fn()

function setCookies(list: { name: string; value: string }[]) {
  jest.mocked(cookies).mockResolvedValue({
    getAll: () => list,
  } as unknown as Awaited<ReturnType<typeof cookies>>)
}

function respond(status: number, body?: unknown) {
  fetchMock.mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  )
}

// The shop has one auth integration and takes any session; the demo takes only the request's
describe.each([
  ['the shop', null, 'signed-in'],
  ['the demo', { defaultSelection: 'acme_none_mock_mock_acme' }, 'unknown'],
] as const)('getServerSession as %s', (_, demo, withOtherAuth) => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockDemo = demo
    jest.mocked(createBffFetchWithCookies).mockResolvedValue({
      fetch: fetchMock,
    })
  })

  it('is signed out without a session cookie', async () => {
    setCookies([
      // left in browsers by the token cookies before the session cookie
      { name: 'access_token', value: 't1' },
      { name: 'refresh_token', value: 'r1' },
    ])

    await expect(getServerSession()).resolves.toBe('signed-out')
    expect(createBffFetchWithCookies).not.toHaveBeenCalled()
  })

  it('is unknown when the access token expired, without calling the BFF', async () => {
    setCookies([{ name: 'session', value: EXPIRED }])

    await expect(getServerSession()).resolves.toBe('unknown')
    expect(createBffFetchWithCookies).not.toHaveBeenCalled()
    expect(markDegraded).not.toHaveBeenCalled()
  })

  it('is signed in when the BFF returns a customer', async () => {
    setCookies([{ name: 'session', value: LIVE }])
    respond(200, { id: 'c1', email: 'jane@example.com' })

    await expect(getServerSession()).resolves.toBe('signed-in')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/customer/me'),
      expect.anything()
    )
  })

  it(`is ${withOtherAuth} with another auth integration's live session`, async () => {
    setCookies([{ name: 'session', value: OTHER_AUTH }])
    respond(200, { id: 'c1', email: 'jane@example.com' })

    await expect(getServerSession()).resolves.toBe(withOtherAuth)
    expect(createBffFetchWithCookies).toHaveBeenCalledTimes(
      withOtherAuth === 'unknown' ? 0 : 1
    )
  })

  it.each([401, 403])(
    'is signed out when the BFF answers %i (guest token)',
    async (status) => {
      setCookies([{ name: 'session', value: LIVE }])
      respond(status)

      await expect(getServerSession()).resolves.toBe('signed-out')
    }
  )

  it('is unknown and logs when the BFF call fails', async () => {
    setCookies([{ name: 'session', value: LIVE }])
    respond(500)

    await expect(getServerSession()).resolves.toBe('unknown')
    expect(mockLogger.warn).toHaveBeenCalled()
    expect(markDegraded).toHaveBeenCalledTimes(1)
  })
})

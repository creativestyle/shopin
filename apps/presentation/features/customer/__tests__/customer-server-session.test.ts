/**
 * @jest-environment node
 */
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/bff/core/bff-fetch-server-with-cookies', () => ({
  createBffFetchWithCookies: jest.fn(),
}))
jest.mock('@/lib/logger', () => ({ logger: { warn: jest.fn() } }))

import { cookies } from 'next/headers'
import { createBffFetchWithCookies } from '@/lib/bff/core/bff-fetch-server-with-cookies'
import { logger } from '@/lib/logger'
import { getServerSession } from '../customer-server-session'

// The session cookie: `<access expiry in seconds>_<auth integration that wrote it>.<encrypted session>`
const LIVE = `${Math.floor(Date.now() / 1000) + 3600}_mock.sealed`
const EXPIRED = `${Math.floor(Date.now() / 1000) - 60}_mock.sealed`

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

describe('getServerSession', () => {
  beforeEach(() => {
    jest.clearAllMocks()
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
    expect(logger.warn).toHaveBeenCalled()
  })
})

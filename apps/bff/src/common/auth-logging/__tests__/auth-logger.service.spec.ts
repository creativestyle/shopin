import { createHmac } from 'node:crypto'
import type { ConfigService } from '@nestjs/config'
import type { PinoLogger } from 'nestjs-pino'
import type { Request } from 'express'
import {
  AuthLoggerService,
  authLogContextFromRequest,
} from '../auth-logger.service'

const IP = '203.0.113.7'
const USER_AGENT = 'Mozilla/5.0 (Macintosh) TestBrowser/1.0'
const HASH = /^[0-9a-f]{16}$/

function service(signingKey = 'signing-key') {
  const logger = { info: jest.fn(), warn: jest.fn() }
  const config = {
    getOrThrow: jest.fn((name: string) => {
      if (name !== 'JWT_SIGNING_KEY') {
        throw new Error(`no ${name}`)
      }
      return signingKey
    }),
  }
  const authLogger = new AuthLoggerService(
    logger as unknown as PinoLogger,
    config as unknown as ConfigService
  )
  const logFailedLogin = (ip = IP) => {
    authLogger.log({
      action: 'login',
      outcome: 'failure',
      reason: 'invalid_credentials',
      ip,
      userAgent: USER_AGENT,
      correlationId: 'corr-1',
    })
    return logger.warn.mock.lastCall![0] as { auth: Record<string, unknown> }
  }
  return { logFailedLogin }
}

describe('AuthLoggerService', () => {
  it('logs the IP and user agent hashed, never raw', () => {
    const payload = service().logFailedLogin()
    expect(payload.auth.ipHash).toMatch(HASH)
    expect(payload.auth.userAgentHash).toMatch(HASH)
    expect(payload.auth).not.toHaveProperty('ip')
    expect(payload.auth).not.toHaveProperty('userAgent')
    const line = JSON.stringify(payload)
    expect(line).not.toContain(IP)
    expect(line).not.toContain('TestBrowser')
    expect(payload.auth.correlationId).toBe('corr-1')
  })

  it('gives the same address the same hash, and another address another', () => {
    const { logFailedLogin } = service()
    expect(logFailedLogin().auth.ipHash).toBe(logFailedLogin().auth.ipHash)
    expect(logFailedLogin('198.51.100.1').auth.ipHash).not.toBe(
      logFailedLogin().auth.ipHash
    )
  })

  it('keys the hash, so it differs from a plain hash under another key', () => {
    expect(service('key-a').logFailedLogin().auth.ipHash).not.toBe(
      service('key-b').logFailedLogin().auth.ipHash
    )
  })

  it('never logs a plain HMAC under the signing key itself', () => {
    const plain = createHmac('sha256', 'signing-key')
      .update(IP)
      .digest('hex')
      .slice(0, 16)
    expect(service().logFailedLogin().auth.ipHash).not.toBe(plain)
  })
})

describe('authLogContextFromRequest', () => {
  const request = (ip?: string) =>
    ({
      ip,
      headers: { 'x-forwarded-for': '198.51.100.1' },
    }) as unknown as Request

  it("takes the request's address, not the one the client claims", () => {
    expect(authLogContextFromRequest(request(IP)).ip).toBe(IP)
  })

  it('takes no address from the header when the request has none', () => {
    expect(authLogContextFromRequest(request())).not.toHaveProperty('ip')
  })
})

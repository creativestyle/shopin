import {
  ServiceUnavailableException,
  type ExecutionContext,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuthLoggerService } from '../../../common/auth-logging'
import { AuthController } from '../auth.controller'
import { BotProtectionGuard } from '../bot-protection.guard'
import { SignInAttempts } from '../sign-in-attempts'

let served = true
jest.mock('../../../shop/shop', () => ({
  ...jest.requireActual<object>('../../../shop/shop'),
  serves: () => served,
}))

const PERSONAL = {
  email: 'ada@example.com',
  ip: '203.0.113.7',
  userAgent: 'TestBrowser/1.0',
}

/** The guard on one of the controller's routes, over a vendor that answers with `verify`. */
function guardOn(route: keyof AuthController, verify: jest.Mock) {
  const logger = { info: jest.fn(), warn: jest.fn() }
  const guard = new BotProtectionGuard(
    new Reflector(),
    { getServices: () => ({ botProtectionService: { verify } }) } as never,
    new SignInAttempts(),
    new AuthLoggerService(
      logger as never,
      { getOrThrow: () => 'signing-key' } as never
    )
  )
  const headers: Record<string, string> = {
    'x-bot-protection-token': 'token-1',
    'x-forwarded-for': PERSONAL.ip,
    'user-agent': PERSONAL.userAgent,
  }
  const request = {
    id: 'corr-1',
    ip: PERSONAL.ip,
    headers,
    header: (name: string) => headers[name.toLowerCase()],
    body: { email: PERSONAL.email, password: 'secret123' },
  }
  const context = {
    getHandler: () => AuthController.prototype[route],
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
  return { logger, run: () => guard.canActivate(context) }
}

const ROUTES = [
  ['register', 'register'],
  ['forgotPassword', 'forgot_password'],
  ['resendVerificationEmail', 'resend_verification_email'],
] as const

describe('BotProtectionGuard', () => {
  beforeEach(() => {
    served = true
  })

  it.each(ROUTES)(
    '%s verifies the token for its own action and logs a block without personal data',
    async (route, action) => {
      const verify = jest.fn(async () => false)
      const { logger, run } = guardOn(route, verify)

      await expect(run()).rejects.toMatchObject({
        status: 400,
        reason: 'challengeRequired',
      })
      expect(verify).toHaveBeenCalledWith('token-1', action)
      expect(logger.warn).toHaveBeenCalledTimes(1)
      const line = JSON.stringify(logger.warn.mock.lastCall)
      expect(JSON.parse(line)).toEqual([
        {
          auth: {
            action,
            outcome: 'failure',
            reason: 'bot_challenge_failed',
            correlationId: 'corr-1',
          },
        },
        `Auth ${action} failed`,
      ])
    }
  )

  it('sign-in verifies only from the 6th attempt, and logs its block the same way', async () => {
    const verify = jest.fn(async () => false)
    const { logger, run } = guardOn('login', verify)
    for (let i = 0; i < 5; i++) {
      await expect(run()).resolves.toBe(true)
    }
    expect(verify).not.toHaveBeenCalled()

    await expect(run()).rejects.toMatchObject({ reason: 'challengeRequired' })
    expect(verify).toHaveBeenCalledWith('token-1', 'login')
    const line = JSON.stringify(logger.warn.mock.lastCall)
    for (const value of Object.values(PERSONAL)) {
      expect(line).not.toContain(value)
    }
    expect(line).not.toMatch(/hash/i)
  })

  it.each([...ROUTES.map(([route]) => route), 'login' as const])(
    "%s passes the vendor's failure on: no pass, and no block in the log",
    async (route) => {
      const down = new ServiceUnavailableException()
      const { logger, run } = guardOn(
        route,
        jest.fn(() => Promise.reject(down))
      )
      if (route === 'login') {
        await Promise.all(Array.from({ length: 5 }, run))
      }
      await expect(run()).rejects.toBe(down)
      expect(logger.warn).not.toHaveBeenCalled()
    }
  )

  it('passes, asking nobody, in a shop without bot protection', async () => {
    served = false
    const verify = jest.fn()
    await expect(guardOn('register', verify).run()).resolves.toBe(true)
    expect(verify).not.toHaveBeenCalled()
  })
})

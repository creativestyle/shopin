import { UnauthorizedException } from '@nestjs/common'
import { SignInAttempts } from '../sign-in-attempts'

const EMAIL = 'ada@example.com'
const MINUTE = 60 * 1000

/** Starts `count` attempts, each ending as `signIn` does; returns which needed a challenge. */
async function attempt(
  attempts: SignInAttempts,
  count: number,
  signIn: () => Promise<{ success: boolean; statusCode?: number }>,
  email = EMAIL
) {
  const asked: boolean[] = []
  for (let i = 0; i < count; i++) {
    asked.push(attempts.start(email))
    await attempts.settle(email, signIn).catch(() => undefined)
  }
  return asked
}
const wrongPassword = async () => ({ success: false, statusCode: 401 })
const NOT_ASKED = Array<boolean>(5).fill(false)

describe('SignInAttempts', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it.each([
    ['answered', wrongPassword],
    ['thrown', () => Promise.reject(new UnauthorizedException())],
    [
      'thrown by the platform',
      () => Promise.reject(Object.assign(new Error(), { statusCode: 401 })),
    ],
  ])(
    'asks from the 6th attempt after 5 wrong passwords, %s',
    async (_, end) => {
      const attempts = new SignInAttempts()

      expect(await attempt(attempts, 6, end)).toEqual([...NOT_ASKED, true])
      expect(attempts.start('ADA@example.com')).toBe(true)
      expect(attempts.start('grace@example.com')).toBe(false)
    }
  )

  it('counts attempts still running, so parallel guesses do not all pass', () => {
    const attempts = new SignInAttempts()
    const asked = Array.from({ length: 8 }, () => attempts.start(EMAIL))
    expect(asked).toEqual([...NOT_ASKED, true, true, true])
  })

  it('asks until 15 minutes after the first failure, however late the last', async () => {
    const attempts = new SignInAttempts()
    await attempt(attempts, 1, wrongPassword)
    jest.advanceTimersByTime(14 * MINUTE)
    await attempt(attempts, 4, wrongPassword)
    expect(attempts.start(EMAIL)).toBe(true)

    jest.advanceTimersByTime(MINUTE)
    expect(await attempt(attempts, 6, wrongPassword)).toEqual([
      ...NOT_ASKED,
      true,
    ])
  })

  it('a success clears the address', async () => {
    const attempts = new SignInAttempts()
    await attempt(attempts, 5, wrongPassword)
    await attempt(attempts, 1, async () => ({ success: true }))
    expect(attempts.start(EMAIL)).toBe(false)
  })

  it.each([
    ['an unverified e-mail', async () => ({ success: false, statusCode: 403 })],
    ['a platform failure', () => Promise.reject(new Error('down'))],
  ])('does not count %s', async (_, end) => {
    const attempts = new SignInAttempts()
    await attempt(attempts, 4, wrongPassword)
    await attempt(attempts, 10, end)
    expect(attempts.start(EMAIL)).toBe(false)
  })

  it('keeps 10,000 addresses, dropping the one whose window began first', () => {
    const attempts = new SignInAttempts()
    const other = (i: number) => `other-${i}@example.com`
    for (let i = 0; i < 6; i++) {
      attempts.start(EMAIL)
    }
    for (let i = 1; i < 10_000; i++) {
      attempts.start(other(i))
    }
    expect(attempts.start(EMAIL)).toBe(true)

    attempts.start(other(10_000))
    expect(attempts.start(EMAIL)).toBe(false)
  })
})

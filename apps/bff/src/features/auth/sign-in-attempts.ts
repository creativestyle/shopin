import { createHash } from 'node:crypto'
import { HttpException, HttpStatus, Injectable } from '@nestjs/common'

const MAX_FAILURES = 5
const WINDOW_MS = 15 * 60 * 1000
const MAX_ACCOUNTS = 10_000

/** The address is kept only as a hash. */
const keyOf = (email: string) =>
  createHash('sha256').update(email.toLowerCase()).digest('hex')

/**
 * Failed sign-ins per submitted address, whether or not it has an account: after 5, a challenge is needed until 15
 * minutes after the first. Kept in this process: each BFF instance counts its own, and a restart clears them.
 */
@Injectable()
export class SignInAttempts {
  private readonly accounts = new Map<
    string,
    { count: number; until: number }
  >()

  /**
   * Counts an attempt before its password is checked, so parallel guesses count too, and returns whether it needs a
   * challenge.
   */
  start(email: string): boolean {
    // The map holds the order the windows began, so the ones that ended come first
    for (const [key, { until }] of this.accounts) {
      if (until > Date.now()) {
        break
      }
      this.accounts.delete(key)
    }
    const key = keyOf(email)
    let entry = this.accounts.get(key)
    if (!entry) {
      if (this.accounts.size >= MAX_ACCOUNTS) {
        this.accounts.delete(this.accounts.keys().next().value!)
      }
      entry = { count: 0, until: Date.now() + WINDOW_MS }
      this.accounts.set(key, entry)
    }
    return ++entry.count > MAX_FAILURES
  }

  private takeBack(email: string): void {
    const key = keyOf(email)
    const entry = this.accounts.get(key)
    if (entry && --entry.count <= 0) {
      this.accounts.delete(key)
    }
  }

  /** Runs a counted sign-in: only a wrong password (401) stays counted, and a success clears the address. */
  async settle<T extends { success: boolean; statusCode?: number }>(
    email: string,
    signIn: () => Promise<T>
  ): Promise<T> {
    let status: number | undefined
    try {
      const result = await signIn()
      status = result.statusCode
      if (result.success) {
        this.accounts.delete(keyOf(email))
      }
      return result
    } catch (error) {
      status =
        error instanceof HttpException
          ? error.getStatus()
          : (error as { statusCode?: number }).statusCode
      throw error
    } finally {
      if (status !== HttpStatus.UNAUTHORIZED) {
        this.takeBack(email)
      }
    }
  }
}

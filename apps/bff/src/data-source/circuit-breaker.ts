import { Logger } from '@nestjs/common'
import type { CapabilityCategory } from '@core/contracts/capabilities/capabilities'
import type { InstalledIntegration } from '../shop/shop'
import {
  isPlatformFailure,
  throughMethods,
  unavailable,
  wrapPort,
} from './port-errors'

/** Platform failures in a row (`isPlatformFailure`: no answer, a timeout, a 5xx) that open the breaker. */
export const BREAKER_FAILURES = 5
/** How long an open breaker answers 503 at once before it lets one call try the platform again. */
export const BREAKER_RESET_MS = 30_000

/**
 * One integration's breaker, kept for the BFF process's life (each BFF instance has its own). Closed: calls go
 * through, and `BREAKER_FAILURES` in a row open it. Open: every call answers 503 at once, nothing reaches the
 * platform, until `BREAKER_RESET_MS` have passed. Half-open: one call goes through while the others still answer at
 * once; its success closes the breaker, its failure opens it again. A refusal (a 4xx or a rate limit) and an error
 * the integration threw itself are answers, not failures.
 */
export class CircuitBreaker {
  private failures = 0
  private openedAt: number | undefined
  private trying = false
  private readonly logger = new Logger(CircuitBreaker.name)

  /** `name`: the category and integration, for the log lines. */
  constructor(
    private readonly name: string,
    private readonly now: () => number = Date.now
  ) {}

  /** The port, with every service call going through this breaker; while open, they answer the category's 503. */
  guard<P extends object>(port: P, category: CapabilityCategory): P {
    return wrapPort(port, (services) =>
      throughMethods(services, (call) => this.call(call, category))
    )
  }

  private call(call: () => unknown, category: CapabilityCategory): unknown {
    // Only the call let through while open settles the trial: one already in flight before it opened does not
    const trial = this.openedAt !== undefined
    if (this.openedAt !== undefined) {
      if (this.trying || this.now() - this.openedAt < BREAKER_RESET_MS) {
        // A rejection, as from the platform: a caller's `.catch` sees it
        return Promise.reject(unavailable(category))
      }
      this.trying = true
      this.logger.log(`${this.name} half-open: one call tries the platform`)
    }
    try {
      return Promise.resolve(call()).then(
        (value) => {
          this.record(undefined, trial)
          return value
        },
        (error: unknown) => {
          this.record(error, trial)
          throw error
        }
      )
    } catch (error) {
      this.record(error, trial)
      throw error
    }
  }

  private record(error: unknown, trial: boolean): void {
    if (trial) {
      this.trying = false
    } else if (this.openedAt !== undefined) {
      // A call started before it opened: while open, only the trial settles it
      return
    }
    if (!isPlatformFailure(error)) {
      this.failures = 0
      if (this.openedAt !== undefined) {
        this.openedAt = undefined
        this.logger.log(`${this.name} closed: the platform answers again`)
      }
      return
    }
    this.failures++
    if (
      trial ||
      (this.openedAt === undefined && this.failures >= BREAKER_FAILURES)
    ) {
      this.openedAt = this.now()
      this.logger.warn(
        `${this.name} open: ${this.failures} failures in a row, answering 503 for ${BREAKER_RESET_MS / 1000} s`
      )
    }
  }
}

/** A breaker per installed integration whose failures are classified; the mocks have no classifier, so none. */
export const createBreakers = (installed: readonly InstalledIntegration[]) =>
  new Map(
    installed
      .filter(({ integration }) => integration.classifyError)
      .map((one) => [
        one,
        new CircuitBreaker(
          `${one.integration.descriptor.category} "${one.id}"`
        ),
      ])
  )

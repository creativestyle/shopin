import { BadRequestException } from '@nestjs/common'

/** The only fields besides `reason` the frontend may hear: each one listed here. */
export type FrontendSafeDetails = { availableQuantity?: number }

/** A 400 whose `reason` (and `details`) survive the global filter, which otherwise strips unknown fields. */
export class FrontendSafeException extends BadRequestException {
  public readonly reason: string
  public readonly details: FrontendSafeDetails
  public readonly errorType = 'frontend-safe'

  constructor(reason: string, details: FrontendSafeDetails = {}) {
    super({
      message: 'Bad request',
      reason,
      ...details,
      errorType: 'frontend-safe',
    })
    this.reason = reason
    this.details = details
  }
}

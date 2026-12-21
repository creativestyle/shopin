import { BadRequestException } from '@nestjs/common'

/** Facts the frontend needs beside the reason, e.g. the lines a refusal is about. */
export type FrontendSafeDetails = Readonly<
  Record<string, string | number | readonly string[]>
>

/** A 400 whose `reason` (and `details`, if any) survive the global filter, which otherwise strips unknown fields. */
export class FrontendSafeException extends BadRequestException {
  public readonly reason: string
  public readonly details?: FrontendSafeDetails
  public readonly errorType = 'frontend-safe'

  constructor(reason: string, details?: FrontendSafeDetails) {
    super({
      message: 'Bad request',
      reason,
      ...(details && { details }),
      errorType: 'frontend-safe',
    })
    this.reason = reason
    this.details = details
  }
}

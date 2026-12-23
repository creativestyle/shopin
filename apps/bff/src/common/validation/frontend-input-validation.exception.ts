import { BadRequestException } from '@nestjs/common'

/** What the visitor is told of a refused value. */
export type InputIssue = { code?: string; path: PropertyKey[] }

export class FrontendInputValidationException extends BadRequestException {
  public readonly issues: InputIssue[]
  public readonly errorType = 'frontend-input-validation'
  constructor(issues: InputIssue[]) {
    super({
      message: 'Validation failed',
      issues,
      errorType: 'frontend-input-validation',
    })
    this.issues = issues
  }
}

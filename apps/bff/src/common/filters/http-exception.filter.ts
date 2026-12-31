import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common'
import type { Request } from 'express'
import { STATUS_CODES } from 'node:http'
import type { ZodError } from 'zod'
import { ENV_DEFAULTS } from '@config/constants'
import { PUBLIC_ERROR_CODES } from '@core/contracts/core/error-codes'
import { scrubLog } from '@core/logger-config'
import { BFF_LAYER, type NestExceptionForLog } from '../logger/logger.config'
import { FrontendInputValidationException } from '../validation/frontend-input-validation.exception'
import { FrontendSafeException } from '../errors/frontend-safe.exception'

/** A 4xx without an entry of its own in STATUS_BODY_MAP. */
type ClientErrorStatus = number & { readonly clientError: unique symbol }

/** Machine-readable discriminator our own exceptions may attach to any status. */
type ErrorCode = { code?: string }

type ErrorBody = ErrorCode &
  (
    | { statusCode: 400; message: string; issues?: ZodError['issues'] }
    | {
        statusCode: 400
        message: string
        reason: string
        details?: FrontendSafeException['details']
      }
    | { statusCode: 401; message: string }
    | { statusCode: 403; message: string }
    | { statusCode: 404; message: string }
    | { statusCode: 409; message: string }
    | { statusCode: 429; message: string }
    | { statusCode: ClientErrorStatus; message: string }
    | { statusCode: 500; message: string }
    | { statusCode: 502; message: string }
    | { statusCode: 503; message: string }
    | { statusCode: 504; message: string }
  )

const STATUS_BODY_MAP: Record<number, ErrorBody> = {
  [HttpStatus.BAD_REQUEST]: { statusCode: 400, message: 'Bad request' },
  [HttpStatus.UNAUTHORIZED]: {
    statusCode: 401,
    message: 'Unauthorized',
  },
  [HttpStatus.FORBIDDEN]: {
    statusCode: 403,
    message: 'Forbidden',
  },
  [HttpStatus.NOT_FOUND]: { statusCode: 404, message: 'Not Found' },
  [HttpStatus.CONFLICT]: { statusCode: 409, message: 'Conflict' },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    statusCode: 429,
    message: 'Too many requests',
  },
  // Platform failures an integration translated; the platform's message is only logged
  [HttpStatus.BAD_GATEWAY]: { statusCode: 502, message: 'Bad gateway' },
  [HttpStatus.SERVICE_UNAVAILABLE]: {
    statusCode: 503,
    message: 'Service unavailable',
  },
  [HttpStatus.GATEWAY_TIMEOUT]: { statusCode: 504, message: 'Gateway timeout' },
}

const DEFAULT_ERROR_BODY: ErrorBody = {
  statusCode: 500,
  message: 'Internal server error',
}

const isClientErrorStatus = (status: number): status is ClientErrorStatus =>
  status >= HttpStatus.BAD_REQUEST && status < HttpStatus.INTERNAL_SERVER_ERROR

/** An http-errors error Express raised before Nest (e.g. body-parser's 413, 415), not a platform error. */
function isExpressClientError(
  exception: unknown
): exception is Error & { status: ClientErrorStatus } {
  if (!(exception instanceof Error)) {
    return false
  }
  const { expose, status, statusCode } = exception as {
    expose?: unknown
    status?: unknown
    statusCode?: unknown
  }
  return (
    expose === true &&
    typeof status === 'number' &&
    status === statusCode &&
    isClientErrorStatus(status)
  )
}

/** Set on 5xx bodies only when BFF_ERROR_DETAILS is true; off by default. */
type DevErrorDetail = { layer?: string; detail?: string }

type RequestWithNestException = Request & {
  __nestException?: NestExceptionForLog
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse()
    const request = ctx.getRequest<RequestWithNestException>()

    const status = this.getStatusFromException(exception)
    const body = this.mapExceptionToErrorBody(exception, status)
    this.attachExceptionForLog(exception, request, body.statusCode)

    response
      .status(body.statusCode)
      .json({ ...body, ...this.getDevErrorDetail(exception, body.statusCode) })
  }

  private getDevErrorDetail(
    exception: unknown,
    status: number
  ): DevErrorDetail {
    if (
      (process.env.BFF_ERROR_DETAILS || ENV_DEFAULTS.BFF_ERROR_DETAILS) !==
        'true' ||
      status < HttpStatus.INTERNAL_SERVER_ERROR
    ) {
      return {}
    }
    return {
      layer: BFF_LAYER,
      detail:
        exception instanceof Error ? exception.message : String(exception),
    }
  }

  private getStatusFromException(exception: unknown): number {
    // Check for Resource Owner Password Credentials Grant message first
    // This happens when anonymous tokens are used to access endpoints that require password grant tokens
    // This is a 403 Forbidden (authorization issue) not 401 Unauthorized (authentication issue)
    // because the user has valid credentials but insufficient permissions (wrong grant type)
    if (exception instanceof Error) {
      const message = exception.message
      if (
        typeof message === 'string' &&
        message.includes('Resource Owner Password Credentials Grant')
      ) {
        return HttpStatus.FORBIDDEN
      }
    }

    if (exception instanceof HttpException) {
      return exception.getStatus()
    }
    if (isExpressClientError(exception)) {
      return exception.status
    }
    if (exception instanceof Error && exception.message === 'invalid_token') {
      return HttpStatus.UNAUTHORIZED
    }
    return HttpStatus.INTERNAL_SERVER_ERROR
  }

  private mapExceptionToErrorBody(
    exception: unknown,
    status: number
  ): ErrorBody {
    // FrontendInputValidationException is the only validation error we can safely expose to the frontend.
    // Other validation errors should result in 500 without exposing details to prevent information leakage.
    if (exception instanceof FrontendInputValidationException) {
      return {
        statusCode: 400,
        message: 'Validation failed',
        issues: exception.issues,
      }
    }

    // Carries an explicit reason code the frontend maps to a specific message.
    if (exception instanceof FrontendSafeException) {
      return {
        statusCode: 400,
        message: 'Bad request',
        reason: exception.reason,
        ...(exception.details && { details: exception.details }),
      }
    }

    const body = STATUS_BODY_MAP[status] ?? this.clientErrorBody(status)

    // Only allow-listed codes are forwarded, never the exception message
    const code = this.getPublicErrorCode(exception)
    if (code) {
      const message =
        status === HttpStatus.BAD_REQUEST ? 'Bad Request' : body.message
      return { statusCode: body.statusCode, message, code } as ErrorBody
    }

    return body
  }

  private clientErrorBody(status: number): ErrorBody {
    if (!isClientErrorStatus(status)) {
      return DEFAULT_ERROR_BODY
    }
    return {
      statusCode: status,
      message: STATUS_CODES[status] ?? 'Client error',
    }
  }

  private getPublicErrorCode(exception: unknown): string | undefined {
    if (!(exception instanceof HttpException)) {
      return undefined
    }

    const response = exception.getResponse()
    if (response === null || typeof response !== 'object') {
      return undefined
    }

    const code = (response as { code?: unknown }).code
    return typeof code === 'string' && PUBLIC_ERROR_CODES.has(code)
      ? code
      : undefined
  }

  /**
   * Attach the exception's safe fields to the request so pino-http logs them on the request line: the answered
   * status and a code (the public code, else the class name). No message: it can carry the platform's data. An
   * HttpException with a cause (a translated platform error) adds that cause's status and code as `upstream` when it
   * has either, and so does an error passed through raw (a platform error no classifier mapped) when it has a status or
   * a code of its own. Our own bugs (anything not an HttpException answered 5xx) add the stack frames, without the
   * message line.
   */
  private attachExceptionForLog(
    exception: unknown,
    request: RequestWithNestException,
    status: number
  ): void {
    const isHttp = exception instanceof HttpException
    // Express's own client errors (body-parser's 413) are no platform's: no upstream
    const source = isHttp
      ? exception.cause
      : isExpressClientError(exception)
        ? undefined
        : exception
    const stack = exception instanceof Error ? exception.stack : undefined
    const code =
      this.getPublicErrorCode(exception) ??
      (exception instanceof Error ? exception.name : 'Error')
    // Reduced here: pino-http adds this as a child binding, which the scrub formatter never sees
    const reduced = scrubLog({ error: source }).error
    // A string or censored value (a thrown non-object, a string cause) is not attached
    const upstream =
      reduced instanceof Object
        ? (reduced as NonNullable<NestExceptionForLog['upstream']>)
        : undefined
    request.__nestException = {
      status,
      code,
      ...(upstream &&
        (upstream.status !== undefined ||
          (upstream.code !== undefined &&
            (isHttp || upstream.code !== code))) && {
          upstream,
        }),
      ...(!isHttp &&
        status >= HttpStatus.INTERNAL_SERVER_ERROR &&
        stack && {
          frames: stack
            .split('\n')
            .filter((line) => line.startsWith('    at ')),
        }),
    }
  }
}

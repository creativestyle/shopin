import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common'
import type { Request } from 'express'
import type { ZodError } from 'zod'
import { PUBLIC_ERROR_CODES } from '@core/contracts/core/error-codes'
import { scrubLog } from '@core/logger-config'
import { BFF_LAYER, type NestExceptionForLog } from '../logger/logger.config'
import { FrontendInputValidationException } from '../validation/frontend-input-validation.exception'
import { FrontendSafeException } from '../errors/frontend-safe.exception'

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
    | { statusCode: 413; message: string }
    | { statusCode: 415; message: string }
    | { statusCode: 429; message: string }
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
  [HttpStatus.PAYLOAD_TOO_LARGE]: {
    statusCode: 413,
    message: 'Payload too large',
  },
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: {
    statusCode: 415,
    message: 'Unsupported media type',
  },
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

/** The status the body parser refused a request with (an exposed 4xx, e.g. 413 over its limit), else undefined */
function refusedBodyStatus(exception: unknown): number | undefined {
  const { expose, status } = exception as { expose?: unknown; status?: unknown }
  return exception instanceof Error &&
    expose === true &&
    typeof status === 'number' &&
    status >= 400 &&
    status < 500
    ? status
    : undefined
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
      process.env.BFF_ERROR_DETAILS !== 'true' ||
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
    const refused = refusedBodyStatus(exception)
    if (refused) {
      return STATUS_BODY_MAP[refused] ? refused : HttpStatus.BAD_REQUEST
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

    const body = STATUS_BODY_MAP[status] ?? DEFAULT_ERROR_BODY

    // Only allow-listed codes are forwarded, never the exception message
    const code = this.getPublicErrorCode(exception)
    if (code) {
      const message =
        status === HttpStatus.BAD_REQUEST ? 'Bad Request' : body.message
      return { statusCode: body.statusCode, message, code } as ErrorBody
    }

    return body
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
   * a code of its own. Our own bugs (anything not an HttpException or a refused body) add the stack frames, without the
   * message line.
   */
  private attachExceptionForLog(
    exception: unknown,
    request: RequestWithNestException,
    status: number
  ): void {
    const isHttp = exception instanceof HttpException
    const stack = exception instanceof Error ? exception.stack : undefined
    const code =
      this.getPublicErrorCode(exception) ??
      (exception instanceof Error ? exception.name : 'Error')
    const source = isHttp ? exception.cause : exception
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
        refusedBodyStatus(exception) === undefined &&
        stack && {
          frames: stack
            .split('\n')
            .filter((line) => line.startsWith('    at ')),
        }),
    }
  }
}

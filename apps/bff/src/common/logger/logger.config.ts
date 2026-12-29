import type { Request, RequestHandler } from 'express'
import type { Params } from 'nestjs-pino'
import type { LoggerOptions } from 'pino'
import { pinoHttp, type Options } from 'pino-http'
import {
  CORRELATION_ID_HEADER,
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from '@config/constants'
import {
  getLogLevel,
  isPrettyPrintEnabled,
  generateCorrelationId,
  isValidCorrelationId,
  createGcpFormatters,
  createTimestamp,
  createPrettyTransport,
  scrubLogMethod,
} from '@core/logger-config'

function getCorrelationId(req: Request): string {
  const existingId = req.headers[CORRELATION_ID_HEADER]
  if (typeof existingId === 'string' && isValidCorrelationId(existingId)) {
    return existingId
  }
  return generateCorrelationId()
}

function shouldSkipRequestLog(req: Request): boolean {
  const path = (req.url ?? '').split('?')[0]
  return (
    path === '/bff/health' ||
    path === '/bff/ready' ||
    path === '/health' ||
    path === '/ready'
  )
}

/** Names the BFF in error logs and dev error responses, so a failure points at its layer. */
export const BFF_LAYER = 'bff'

/** Level, scrubbing, formatters and transport shared by the HTTP logger and the process logger. */
export function createBaseLoggerOptions(): LoggerOptions {
  return {
    level: getLogLevel(),
    hooks: { logMethod: scrubLogMethod },
    formatters: createGcpFormatters('bff'),
    timestamp: createTimestamp,
    transport: isPrettyPrintEnabled() ? createPrettyTransport() : undefined,
  }
}

/**
 * BFF HTTP logging config. For developer rules and log shape, see docs/LOGGING.md.
 */

/** Request extension set by HttpErrorFilter so pino-http can include exception in the log. */
export type NestExceptionForLog = {
  status: number
  code: string
  frames?: string[]
  upstream?: { status?: number; code?: string }
}

/**
 * Pino config for BFF. Aligns with common best practices:
 *
 * - Single HTTP logger: pino-http logs every request (one line per request); no duplicate
 *   logging from filters. Express/Node guidance: use one logger instance, avoid console.
 * - customLogLevel by status: info (2xx), warn (4xx), error (5xx) — matches pino-http README.
 * - Correlation ID: genReqId from header or generated; in customProps for structured logs
 *   and traceability (correlation IDs in JSON logs are standard for observability).
 * - Exception in one place: filter attaches __nestException to req; pino-http includes it
 *   via customProps so its status, code (and frames for our own bugs) appear in the same log line (Nest doesn’t
 *   pass exceptions to pino-http’s err, so we use request attachment).
 * - Redaction, GCP formatters, health-path skip: see @core/logger-config.
 */
export function createLoggerConfig(): Params {
  return { pinoHttp: createRequestLogOptions() }
}

function createRequestLogOptions(): Options {
  return {
    ...createBaseLoggerOptions(),
    genReqId: (req, res) => {
      const id = getCorrelationId(req as Request)
      res.setHeader(CORRELATION_ID_HEADER, id)
      return id
    },

    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        // Path only (no query string) to avoid logging tokens, OAuth codes, API keys, etc.
        path: (req.url ?? '').split('?')[0],
      }),
      res: (res) => ({
        statusCode: res.statusCode,
      }),
    },

    customLogLevel: (_req, res, err) => {
      if (res.statusCode >= 500 || err) {
        return 'error'
      }
      if (res.statusCode >= 400) {
        return 'warn'
      }
      return 'info'
    },

    autoLogging: { ignore: (req) => shouldSkipRequestLog(req as Request) },

    customSuccessMessage: (_req, res, responseTime) =>
      `request completed ${res.statusCode} (${responseTime}ms)`,

    customProps: (req) => {
      const request = req as Request & {
        id?: string
        __nestException?: NestExceptionForLog
      }
      const props: Record<string, unknown> = {
        correlationId: request.id,
      }
      if (request.__nestException) {
        props.layer = BFF_LAYER
        // Child bindings skip the scrub formatter: only fields already reduced to safe values may go here
        props.exception = request.__nestException
      }
      // Lets dashboards and SLOs leave synthetic traffic out; grants nothing
      if (
        request.headers[SYNTHETIC_TRAFFIC_HEADER] === SYNTHETIC_TRAFFIC_VALUE
      ) {
        props.synthetic = true
      }
      return props
    },
  }
}

/**
 * The request logger for main.ts to register before Nest's body parsers, so a body they refuse (413, 415) is logged
 * too. Logs only requests under the global prefix, like the module middleware it replaces.
 */
export function createRequestLogger(prefix: string): RequestHandler {
  const logger = pinoHttp(createRequestLogOptions())
  const base = `/${prefix}`
  return (req, res, next) =>
    // Express matches routes in any letter case: so does this
    `${req.path.toLowerCase()}/`.startsWith(`${base}/`)
      ? logger(req, res, next)
      : next()
}

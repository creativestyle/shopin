import pino, { type DestinationStream, type Logger } from 'pino'
import { createGcpFormatters, scrubLog } from '@core/logger-config'
import { BFF_LAYER, createBaseLoggerOptions } from './logger.config'

type ProcessLike = Pick<typeof process, 'on' | 'exit'>

/**
 * Standalone logger for failures outside any request, before or after Nest's logger exists. A crash must name its
 * cause, so its `error` keeps message and stack, with e-mail addresses and credentials still cut from the text; the
 * shared formatter would reduce it to status and code.
 */
export function createProcessLogger(destination?: DestinationStream): Logger {
  const { log, ...formatters } = createGcpFormatters('bff')
  const options = {
    ...createBaseLoggerOptions(),
    formatters: {
      ...formatters,
      log: ({ error, ...object }: Record<string, unknown>) => ({
        ...log(object),
        ...(error instanceof Object && {
          error: scrubLog(error as Record<string, unknown>),
        }),
      }),
    },
  }
  return destination ? pino(options, destination) : pino(options)
}

function toLoggedError(reason: unknown) {
  return reason instanceof Error
    ? { name: reason.name, message: reason.message, stack: reason.stack }
    : { message: String(reason) }
}

/** Logs a failure that ends the BFF process, then exits non-zero. */
export function logFatal(
  logger: Logger,
  message: string,
  reason: unknown,
  proc: ProcessLike = process
): void {
  logger.fatal({ layer: BFF_LAYER, error: toLoggedError(reason) }, message)
  proc.exit(1)
}

/** Crashes stay crashes (Node's default for both), but leave a JSON log line naming the BFF first. */
export function registerProcessErrorHandlers(
  logger: Logger,
  proc: ProcessLike = process
): void {
  proc.on('unhandledRejection', (reason) =>
    logFatal(logger, 'Unhandled promise rejection', reason, proc)
  )
  proc.on('uncaughtException', (error) =>
    logFatal(logger, 'Uncaught exception', error, proc)
  )
}

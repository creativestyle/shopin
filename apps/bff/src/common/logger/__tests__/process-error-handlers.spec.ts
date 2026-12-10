import { EventEmitter } from 'node:events'
import type { Logger } from 'pino'
import {
  logFatal,
  registerProcessErrorHandlers,
} from '../process-error-handlers'

function setup() {
  const proc = Object.assign(new EventEmitter(), { exit: jest.fn() })
  const logger = { fatal: jest.fn() } as unknown as Logger & {
    fatal: jest.Mock
  }
  registerProcessErrorHandlers(
    logger,
    proc as unknown as Parameters<typeof registerProcessErrorHandlers>[1]
  )
  return { proc, logger }
}

describe('registerProcessErrorHandlers', () => {
  it('logs an unhandled rejection with the BFF layer, then exits non-zero', () => {
    const { proc, logger } = setup()

    proc.emit('unhandledRejection', new TypeError('price is not a number'))

    expect(logger.fatal).toHaveBeenCalledWith(
      {
        layer: 'bff',
        error: {
          name: 'TypeError',
          message: 'price is not a number',
          stack: expect.stringContaining('price is not a number'),
        },
      },
      'Unhandled promise rejection'
    )
    expect(proc.exit).toHaveBeenCalledWith(1)
  })

  it('logs a rejection with a non-Error reason as its message', () => {
    const { proc, logger } = setup()

    proc.emit('unhandledRejection', 'plain string')

    expect(logger.fatal).toHaveBeenCalledWith(
      { layer: 'bff', error: { message: 'plain string' } },
      'Unhandled promise rejection'
    )
  })

  it('logs an uncaught exception with the BFF layer, then exits non-zero', () => {
    const { proc, logger } = setup()

    proc.emit('uncaughtException', new Error('boom'))

    expect(logger.fatal).toHaveBeenCalledWith(
      {
        layer: 'bff',
        error: expect.objectContaining({ name: 'Error', message: 'boom' }),
      },
      'Uncaught exception'
    )
    expect(proc.exit).toHaveBeenCalledWith(1)
  })
})

describe('logFatal', () => {
  it('logs a failed start with the BFF layer, then exits non-zero', () => {
    const logger = { fatal: jest.fn() } as unknown as Logger & {
      fatal: jest.Mock
    }
    const proc = { on: jest.fn(), exit: jest.fn() }

    logFatal(
      logger,
      'BFF failed to start',
      new Error('listen EADDRINUSE'),
      proc as unknown as Parameters<typeof logFatal>[3]
    )

    expect(logger.fatal).toHaveBeenCalledWith(
      {
        layer: 'bff',
        error: expect.objectContaining({ message: 'listen EADDRINUSE' }),
      },
      'BFF failed to start'
    )
    expect(proc.exit).toHaveBeenCalledWith(1)
  })
})

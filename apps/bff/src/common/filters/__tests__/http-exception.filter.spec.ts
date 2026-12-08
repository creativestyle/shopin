import {
  ArgumentsHost,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { HttpErrorFilter } from '../http-exception.filter'
import { ZodError } from 'zod'
import { FrontendInputValidationException } from '../../validation/frontend-input-validation.exception'
import { FrontendSafeException } from '../../errors/frontend-safe.exception'
import type { PortErrorKind } from '@core/integration-kit'
import { portError, translateErrors } from '../../../data-source/port-errors'

function createHttpHostMock() {
  let statusCodeSet: number | undefined
  let jsonBody: unknown

  const response = {
    status(code: number) {
      statusCodeSet = code
      return this
    },
    json(body: unknown) {
      jsonBody = body
      return this
    },
  }

  const request: Record<string, unknown> & { method: string; url: string } = {
    method: 'GET',
    url: '/test',
  }

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost

  return {
    host,
    getStatus: () => statusCodeSet,
    getJson: () => jsonBody,
    request,
  }
}

describe('HttpErrorFilter', () => {
  it('returns 400 with issues for FrontendInputValidationException (validation)', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    const zerr = new ZodError([
      { code: 'custom', path: ['field'], message: 'Required' },
    ])
    const exception = new FrontendInputValidationException(zerr.issues)

    filter.catch(exception, host)

    expect(getStatus()).toBe(400)
    expect(getJson()).toEqual({
      statusCode: 400,
      message: 'Validation failed',
      issues: zerr.issues,
    })
    expect(request.__nestException).toEqual({
      name: 'FrontendInputValidationException',
      message: expect.any(String),
    })
  })

  it('returns 400 with only the reason for FrontendSafeException', () => {
    const { host, getStatus, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new FrontendSafeException('expired'), host)

    expect(getStatus()).toBe(400)
    expect(getJson()).toEqual({
      statusCode: 400,
      message: 'Bad request',
      reason: 'expired',
    })
  })

  it('returns 500 for ZodError (validation thrown directly)', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    const zerr = new ZodError([])
    filter.catch(zerr, host)

    expect(getStatus()).toBe(500)
    expect(getJson()).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    })
    expect(request.__nestException).toMatchObject({
      name: 'Error',
      message: expect.any(String),
    })
    expect(request.__nestException).toHaveProperty('stack')
  })

  it('returns 401 for UnauthorizedException', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new UnauthorizedException(), host)

    expect(getStatus()).toBe(401)
    expect(getJson()).toEqual({ statusCode: 401, message: 'Unauthorized' })
    expect(request.__nestException).toEqual({
      name: 'UnauthorizedException',
      message: 'Unauthorized',
    })
  })

  it('returns 402 for an unpaid cart', () => {
    const { host, getStatus, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new HttpException('Cart payment is not authorized', 402), host)

    expect(getStatus()).toBe(402)
    expect(getJson()).toEqual({ statusCode: 402, message: 'Payment Required' })
  })

  it('forwards a machine-readable code from our own exceptions', () => {
    const { host, getStatus, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(
      new HttpException(
        {
          statusCode: 400,
          message: 'Invalid current password',
          code: 'INVALID_CURRENT_PASSWORD',
        },
        400
      ),
      host
    )

    expect(getStatus()).toBe(400)
    expect(getJson()).toEqual({
      statusCode: 400,
      message: 'Bad Request',
      code: 'INVALID_CURRENT_PASSWORD',
    })
  })

  it('drops codes that are not on the public allow-list', () => {
    const { host, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(
      new HttpException({ message: 'x', code: 'INTERNAL_DB_ID_42' }, 401),
      host
    )

    expect(getJson()).toEqual({ statusCode: 401, message: 'Unauthorized' })
  })

  it('does not forward non-string codes or exception messages', () => {
    const { host, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(
      new HttpException({ message: 'internals leak', code: 42 }, 401),
      host
    )

    expect(getJson()).toEqual({ statusCode: 401, message: 'Unauthorized' })
  })

  it('returns 404 for NotFoundException', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new NotFoundException(), host)

    expect(getStatus()).toBe(404)
    expect(getJson()).toEqual({ statusCode: 404, message: 'Not Found' })
    expect(request.__nestException).toEqual({
      name: 'NotFoundException',
      message: 'Not Found',
    })
  })

  it('logs the stack of an exception whose status it answers as 500', () => {
    const { host, getStatus, request } = createHttpHostMock()

    new HttpErrorFilter().catch(new HttpException('gone', 410), host)

    expect(getStatus()).toBe(500)
    expect(request.__nestException).toHaveProperty(
      'stack',
      expect.stringContaining('gone')
    )
  })

  it('returns 500 for generic Error', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new Error('boom'), host)

    expect(getStatus()).toBe(500)
    expect(getJson()).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    })
    expect(request.__nestException).toMatchObject({
      name: 'Error',
      message: 'boom',
    })
    expect(request.__nestException).toHaveProperty('stack')
  })

  describe('platform failures translated by an integration', () => {
    const platformMessage = 'upstream host db-7.internal refused: token abc123'
    const platformError = Object.assign(new Error(platformMessage), {
      statusCode: 400,
    })

    it.each<[PortErrorKind, number, string]>([
      ['bad-gateway', 502, 'Bad gateway'],
      ['unavailable', 503, 'Service unavailable'],
      ['timeout', 504, 'Gateway timeout'],
    ])(
      'answers %s as thrown: %i with a fixed message',
      (kind, status, message) => {
        const { host, getStatus, getJson, request } = createHttpHostMock()

        new HttpErrorFilter().catch(portError(kind, platformError), host)

        expect(getStatus()).toBe(status)
        expect(getJson()).toEqual({ statusCode: status, message })
        expect(request.__nestException).toMatchObject({
          message: platformMessage,
        })
        expect(request.__nestException).toHaveProperty('stack')
      }
    )

    it('answers an upstream error the request caused with a fixed 400', () => {
      const { host, getStatus, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(portError('bad-request', platformError), host)

      expect(getStatus()).toBe(400)
      expect(getJson()).toEqual({ statusCode: 400, message: 'Bad request' })
    })

    it('answers a platform rejection of our own bad call with a fixed 500', async () => {
      const { host, getStatus, getJson, request } = createHttpHostMock()
      const port = translateErrors(
        {
          cartService: {
            getCart: async () => {
              throw platformError
            },
          },
        },
        () => undefined
      )

      const error = await port.cartService.getCart().catch((e: unknown) => e)
      new HttpErrorFilter().catch(error, host)

      expect(getStatus()).toBe(500)
      expect(getJson()).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      })
      expect(JSON.stringify(getJson())).not.toContain(platformMessage)
      expect(request.__nestException).toMatchObject({
        message: platformMessage,
      })
    })
  })

  describe('error details in development', () => {
    const nodeEnv = process.env.NODE_ENV

    afterEach(() => {
      process.env.NODE_ENV = nodeEnv
    })

    it('adds the layer and the exception message to a 5xx body', () => {
      process.env.NODE_ENV = 'development'
      const { host, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(new TypeError('price is not a number'), host)

      expect(getJson()).toEqual({
        statusCode: 500,
        message: 'Internal server error',
        layer: 'bff',
        detail: 'price is not a number',
      })
    })

    it('keeps a 4xx body free of details', () => {
      process.env.NODE_ENV = 'development'
      const { host, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(new NotFoundException(), host)

      expect(getJson()).toEqual({ statusCode: 404, message: 'Not Found' })
    })

    it.each([['production'], ['test'], [undefined]])(
      'adds no details when NODE_ENV is %s',
      (env) => {
        if (env === undefined) {
          delete process.env.NODE_ENV
        } else {
          process.env.NODE_ENV = env
        }
        const { host, getJson } = createHttpHostMock()

        new HttpErrorFilter().catch(new Error('boom'), host)

        expect(getJson()).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        })
      }
    )
  })
})

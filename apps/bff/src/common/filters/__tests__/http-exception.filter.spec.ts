import {
  ArgumentsHost,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { ThrottlerException } from '@nestjs/throttler'
import { HttpErrorFilter } from '../http-exception.filter'
import { z, ZodError } from 'zod'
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
      status: 400,
      code: 'FrontendInputValidationException',
    })
  })

  it('returns 400 with only the reason for FrontendSafeException', () => {
    const { host, getStatus, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new FrontendSafeException('outOfPeriod'), host)

    expect(getStatus()).toBe(400)
    expect(getJson()).toEqual({
      statusCode: 400,
      message: 'Bad request',
      reason: 'outOfPeriod',
    })
  })

  it('returns the details of a FrontendSafeException beside its reason', () => {
    const { host, getJson } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(
      new FrontendSafeException('unassignedQuantity', {
        lineItemIds: ['line-1'],
      }),
      host
    )

    expect(getJson()).toEqual({
      statusCode: 400,
      message: 'Bad request',
      reason: 'unassignedQuantity',
      details: { lineItemIds: ['line-1'] },
    })
  })

  it('returns 500 for ZodError (validation thrown directly)', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    let zerr: unknown
    try {
      z.object({ sku: z.string() }).parse({ sku: 1 })
    } catch (error) {
      zerr = error
    }
    filter.catch(zerr, host)

    expect(getStatus()).toBe(500)
    expect(getJson()).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    })
    expect(request.__nestException).toEqual({
      status: 500,
      code: 'ZodError',
      frames: expect.arrayContaining([expect.stringMatching(/^ {4}at /)]),
    })
  })

  it('returns 401 for UnauthorizedException', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
    const filter = new HttpErrorFilter()

    filter.catch(new UnauthorizedException(), host)

    expect(getStatus()).toBe(401)
    expect(getJson()).toEqual({ statusCode: 401, message: 'Unauthorized' })
    expect(request.__nestException).toEqual({
      status: 401,
      code: 'UnauthorizedException',
    })
  })

  it('forwards a machine-readable code from our own exceptions', () => {
    const { host, getStatus, getJson, request } = createHttpHostMock()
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
    expect(request.__nestException).toEqual({
      status: 400,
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
      status: 404,
      code: 'NotFoundException',
    })
  })

  describe('client errors without an entry of their own', () => {
    it.each<[number, string]>([
      [405, 'Method Not Allowed'],
      [410, 'Gone'],
      [413, 'Payload Too Large'],
      [415, 'Unsupported Media Type'],
      [422, 'Unprocessable Entity'],
      [423, 'Locked'],
      [499, 'Client error'],
    ])('answers %i with its status and a fixed message', (status, message) => {
      const { host, getStatus, getJson, request } = createHttpHostMock()

      new HttpErrorFilter().catch(
        new HttpException('cart abc123 of jane@x.test', status),
        host
      )

      expect(getStatus()).toBe(status)
      expect(getJson()).toEqual({ statusCode: status, message })
      expect(request.__nestException).toEqual({ status, code: 'HttpException' })
    })

    it('forwards an allow-listed code on such a status', () => {
      const { host, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(
        new HttpException({ code: 'INVALID_CURRENT_PASSWORD' }, 422),
        host
      )

      expect(getJson()).toEqual({
        statusCode: 422,
        message: 'Unprocessable Entity',
        code: 'INVALID_CURRENT_PASSWORD',
      })
    })

    // The shape body-parser raises through Express before any controller
    it.each<[number, string, string]>([
      [413, 'PayloadTooLargeError', 'Payload Too Large'],
      [415, 'UnsupportedMediaTypeError', 'Unsupported Media Type'],
    ])(
      'answers an Express %i with its status and logs it without frames',
      (status, name, message) => {
        const { host, getStatus, getJson, request } = createHttpHostMock()
        const error = Object.assign(new Error('refused for jane@x.test'), {
          name,
          expose: true,
          status,
          statusCode: status,
        })

        new HttpErrorFilter().catch(error, host)

        expect(getStatus()).toBe(status)
        expect(getJson()).toEqual({ statusCode: status, message })
        expect(request.__nestException).toEqual({ status, code: name })
      }
    )

    it('answers a 5xx without an entry of its own as 500', () => {
      const { host, getStatus, getJson, request } = createHttpHostMock()

      new HttpErrorFilter().catch(new HttpException('x', 501), host)

      expect(getStatus()).toBe(500)
      expect(getJson()).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      })
      expect(request.__nestException).toEqual({
        status: 500,
        code: 'HttpException',
      })
    })
  })

  it('logs a rate-limited request by status and name only', () => {
    const { host, request } = createHttpHostMock()

    new HttpErrorFilter().catch(new ThrottlerException(), host)

    expect(request.__nestException).toEqual({
      status: 429,
      code: 'ThrottlerException',
    })
  })

  it.each([
    ['a thrown string', 'jane@x.test failed'],
    ['a string cause', new HttpException('x', 409, { cause: 'jane failed' })],
    ['an empty object cause', new HttpException('x', 409, { cause: {} })],
  ])('logs no upstream for %s', (_, thrown) => {
    const { host, request } = createHttpHostMock()

    new HttpErrorFilter().catch(thrown, host)

    expect(request.__nestException).not.toHaveProperty('upstream')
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
    expect(request.__nestException).toEqual({
      status: 500,
      code: 'Error',
      frames: expect.arrayContaining([expect.stringMatching(/^ {4}at /)]),
    })
    expect(JSON.stringify(request.__nestException)).not.toContain('boom')
  })

  describe('platform failures translated by an integration', () => {
    const platformMessage = 'upstream host db-7.internal refused: token abc123'
    const platformError = Object.assign(new Error(platformMessage), {
      statusCode: 400,
    })

    it.each<[PortErrorKind, number, string, string]>([
      ['bad-gateway', 502, 'Bad gateway', 'BadGatewayException'],
      [
        'unavailable',
        503,
        'Service unavailable',
        'ServiceUnavailableException',
      ],
      ['timeout', 504, 'Gateway timeout', 'GatewayTimeoutException'],
    ])(
      'answers %s as thrown: %i with a fixed message',
      (kind, status, message, code) => {
        const { host, getStatus, getJson, request } = createHttpHostMock()

        new HttpErrorFilter().catch(portError(kind, platformError), host)

        expect(getStatus()).toBe(status)
        expect(getJson()).toEqual({ statusCode: status, message })
        expect(request.__nestException).toEqual({
          status,
          code,
          upstream: { status: 400, code: 'Error' },
        })
        expect(JSON.stringify(request.__nestException)).not.toMatch(
          /db-7|abc123/
        )
      }
    )

    it.each([
      ['ECONNREFUSED', { cause: { code: 'ECONNREFUSED' } }],
      ['NetworkError', undefined],
    ])('logs a wrapped client error with no answer as %s', (code, cause) => {
      const { host, request } = createHttpHostMock()
      const noAnswer = {
        body: null,
        error: Object.assign(new Error('fetch failed'), {
          name: 'NetworkError',
          code: 'NetworkError',
          statusCode: 0,
          ...(cause && { error: new TypeError('fetch failed', cause) }),
        }),
      }

      new HttpErrorFilter().catch(portError('unavailable', noAnswer), host)

      expect(request.__nestException).toEqual({
        status: 503,
        code: 'ServiceUnavailableException',
        upstream: { status: 0, code },
      })
    })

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
      expect(request.__nestException).toEqual({
        status: 500,
        code: 'Error',
        upstream: { status: 400, code: 'Error' },
        frames: expect.any(Array),
      })
      expect(JSON.stringify(request.__nestException)).not.toMatch(/db-7|abc123/)
    })

    it('logs the status and code of a platform error no classifier mapped', () => {
      const { host, getStatus, request } = createHttpHostMock()
      const forbidden = Object.assign(new Error('Forbidden for jane@x.test'), {
        statusCode: 403,
        body: { errors: [{ code: 'insufficient_scope' }] },
      })

      new HttpErrorFilter().catch(forbidden, host)

      expect(getStatus()).toBe(500)
      expect(request.__nestException).toMatchObject({
        status: 500,
        code: 'Error',
        upstream: { status: 403, code: 'insufficient_scope' },
      })
      expect(JSON.stringify(request.__nestException)).not.toContain('jane')
    })

    it('answers a raw platform error carrying a 4xx status as 500', () => {
      const { host, getStatus } = createHttpHostMock()
      const raw = Object.assign(new Error('x'), {
        status: 422,
        statusCode: 422,
      })

      new HttpErrorFilter().catch(raw, host)

      expect(getStatus()).toBe(500)
    })
  })

  describe('error details behind BFF_ERROR_DETAILS', () => {
    const errorDetails = process.env.BFF_ERROR_DETAILS

    afterEach(() => {
      if (errorDetails === undefined) {
        delete process.env.BFF_ERROR_DETAILS
      } else {
        process.env.BFF_ERROR_DETAILS = errorDetails
      }
    })

    it('adds the layer and the exception message to a 5xx body when on', () => {
      process.env.BFF_ERROR_DETAILS = 'true'
      const { host, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(new TypeError('price is not a number'), host)

      expect(getJson()).toEqual({
        statusCode: 500,
        message: 'Internal server error',
        layer: 'bff',
        detail: 'price is not a number',
      })
    })

    it('keeps a 4xx body free of details when on', () => {
      process.env.BFF_ERROR_DETAILS = 'true'
      const { host, getJson } = createHttpHostMock()

      new HttpErrorFilter().catch(new NotFoundException(), host)

      expect(getJson()).toEqual({ statusCode: 404, message: 'Not Found' })
    })

    it.each([['false'], ['1'], [''], [undefined]])(
      'adds no details when BFF_ERROR_DETAILS is %p',
      (value) => {
        if (value === undefined) {
          delete process.env.BFF_ERROR_DETAILS
        } else {
          process.env.BFF_ERROR_DETAILS = value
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

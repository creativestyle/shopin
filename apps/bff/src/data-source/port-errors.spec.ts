import { HttpException, type ArgumentsHost } from '@nestjs/common'
import { z } from 'zod'
import { parseAnswer, type PortErrorKind } from '@core/integration-kit'
import { HttpErrorFilter } from '../common/filters/http-exception.filter'
import { createLoggerConfig } from '../common/logger/logger.config'
import { isPlatformFailure, portError, translateErrors } from './port-errors'

const platformError = Object.assign(new Error('upstream said no'), {
  statusCode: 503,
})

describe('portError', () => {
  it.each<[PortErrorKind, number]>([
    ['not-found', 404],
    ['conflict', 409],
    ['bad-request', 400],
    ['bad-gateway', 502],
    ['unavailable', 503],
    ['rate-limited', 503],
    ['timeout', 504],
  ])(
    'turns %s into %i, keeping the platform error as the cause',
    (kind, status) => {
      const error = portError(kind, platformError)

      expect(error).toBeInstanceOf(HttpException)
      expect(error.getStatus()).toBe(status)
      expect(error.cause).toBe(platformError)
    }
  )
  it('logs the platform message of a client that throws a wrapper, not the wrapper', () => {
    // What a platform client may throw when no answer came back
    const noAnswer = { body: null, error: new Error('fetch failed') }

    expect(portError('unavailable', noAnswer).message).toBe('fetch failed')
  })

  it('logs the system error code fetch gives as its cause, and nothing else of the cause', () => {
    const refused = new TypeError('fetch failed', {
      cause: { code: 'ECONNREFUSED', secret: 'Authorization: Bearer abc' },
    })

    expect(portError('unavailable', refused).message).toBe(
      'fetch failed (ECONNREFUSED)'
    )
  })

  it('logs the system code of a fetch error a platform client wraps in its NetworkError', () => {
    // What a platform's HTTP client throws when fetch gets no answer
    const noAnswer = {
      body: null,
      error: Object.assign(new Error('fetch failed'), {
        name: 'NetworkError',
        code: 'NetworkError',
        statusCode: 0,
        error: new TypeError('fetch failed', {
          cause: { code: 'ECONNREFUSED' },
        }),
      }),
    }

    expect(portError('unavailable', noAnswer).message).toBe(
      'fetch failed (ECONNREFUSED)'
    )
  })
})

describe('translateErrors', () => {
  class Service {
    calls = 0
    async fail(error: unknown): Promise<never> {
      this.calls++
      throw error
    }
    failNow(error: unknown): never {
      throw error
    }
    async ok() {
      return this.inner()
    }
    private inner() {
      return 'ok'
    }
  }

  const classify = (error: unknown): PortErrorKind | undefined =>
    (error as { statusCode?: number }).statusCode === 503
      ? 'unavailable'
      : undefined

  function wrapped() {
    const service = new Service()
    return { service, port: translateErrors({ service }, classify).service }
  }

  it('translates a rejected call the classifier recognises', async () => {
    const { port } = wrapped()

    await expect(port.fail(platformError)).rejects.toMatchObject({
      status: 503,
      cause: platformError,
    })
  })

  it('translates a synchronous throw too', () => {
    const { port } = wrapped()

    expect(() => port.failNow(platformError)).toThrow(
      expect.objectContaining({ status: 503, cause: platformError })
    )
  })

  it('rethrows an error the classifier does not recognise unchanged', async () => {
    const { port } = wrapped()
    const ownBug = Object.assign(new Error('bad call'), { statusCode: 400 })

    await expect(port.fail(ownBug)).rejects.toBe(ownBug)
  })

  it('leaves an exception the integration already chose alone', async () => {
    const { port } = wrapped()
    const chosen = new HttpException('gone', 410)

    await expect(port.fail(chosen)).rejects.toBe(chosen)
  })

  it('rethrows the original error when the classifier itself throws', async () => {
    const service = new Service()
    const port = translateErrors({ service }, () => {
      throw new Error('classifier bug')
    }).service

    await expect(port.fail(platformError)).rejects.toBe(platformError)
  })

  it('translates a rejected thenable that is not a native Promise', async () => {
    const thenable = {
      then: (_: unknown, reject: (e: unknown) => void) => reject(platformError),
    }
    const port = translateErrors(
      { service: { call: () => thenable as unknown as Promise<never> } },
      classify
    ).service

    await expect(port.call()).rejects.toMatchObject({
      status: 503,
      cause: platformError,
    })
  })

  it('keeps results, state and private calls of the service', async () => {
    const { service, port } = wrapped()

    await expect(port.ok()).resolves.toBe('ok')
    await port.fail(new Error('x')).catch(() => undefined)
    expect(service.calls).toBe(1)
    expect(port.calls).toBe(1)
  })
})

describe('an answer that does not match its schema', () => {
  const EMAIL = 'jane.doe@example.com'
  const cartService = {
    getCart: async () =>
      parseAnswer(
        'vendor carts.get',
        z.object({
          byEmail: z.record(z.string(), z.object({ id: z.string() })),
        }),
        { byEmail: { [EMAIL]: { id: 4930123456 } } }
      ),
  }

  /** The body the shopper's request is answered with, and what the request's log line carries of the error. */
  function answered(error: unknown) {
    const request = { headers: {} }
    const json = jest.fn()
    const status = jest.fn(() => ({ json }))
    new HttpErrorFilter().catch(error, {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost)
    const { customProps } = createLoggerConfig().pinoHttp as {
      customProps: (request: unknown) => { exception?: unknown }
    }
    return {
      body: json.mock.calls[0]?.[0],
      logged: customProps(request).exception,
    }
  }

  it.each([
    ['without a classifier', undefined],
    ['whatever the classifier says', () => 'not-found' as const],
  ])(
    'is a 502 with the fixed body %s, and no platform failure',
    async (_, classify) => {
      const error = await translateErrors({ cartService }, classify)
        .cartService.getCart()
        .catch((e: unknown) => e)

      expect(answered(error).body).toEqual({
        statusCode: 502,
        message: 'Bad gateway',
      })
      expect(isPlatformFailure(error)).toBe(false)
    }
  )

  it('is logged with the call, the path and the code, and no value of the answer', async () => {
    const error = await translateErrors({ cartService })
      .cartService.getCart()
      .catch((e: unknown) => e)

    expect(answered(error).logged).toEqual({
      status: 502,
      code: 'BadGatewayException',
      upstream: { code: 'vendor carts.get byEmail.*.id invalid_type' },
    })
  })
})

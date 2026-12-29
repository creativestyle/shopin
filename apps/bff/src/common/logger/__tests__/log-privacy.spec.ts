import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import pino from 'pino'
import pinoHttp from 'pino-http'
import { ConsoleLogger, Logger } from '@nestjs/common'
import { Logger as PinoNestLogger, PinoLogger } from 'nestjs-pino'
import { CORRELATION_ID_HEADER } from '@config/constants'
import { createLoggerConfig } from '../logger.config'

const SECRETS = [
  'hunter2-password',
  'access-token-value',
  'sid=cookie-value',
  'Bearer auth-header-value',
  'csrf-token-value',
  'write-api-key-value',
]
const PERSONAL = [
  'jane.doe@example.com',
  'other.person@example.org',
  'Jane',
  'Doe',
  '+49 30 1234567',
  'Hauptstrasse 5',
  '10115',
]

/** A real pino logger with the BFF's options, writing JSON lines into an array. */
function bffLogger() {
  const lines: string[] = []
  const { pinoHttp } = createLoggerConfig()
  const { formatters, serializers, timestamp, hooks } =
    pinoHttp as pino.LoggerOptions
  const logger = pino(
    { formatters, serializers, timestamp, hooks },
    { write: (line: string) => lines.push(line) }
  )
  return { logger, lines }
}

describe('BFF log lines', () => {
  it('keep no secret or personal data from a deeply nested object', () => {
    const { logger, lines } = bffLogger()
    logger.info(
      {
        order: {
          customer: {
            profile: {
              account: {
                password: SECRETS[0],
                accessToken: SECRETS[1],
                email: PERSONAL[0],
                firstName: PERSONAL[2],
                lastName: PERSONAL[3],
                phone: PERSONAL[4],
                shippingAddress: {
                  streetName: PERSONAL[5],
                  postalCode: PERSONAL[6],
                },
              },
            },
          },
        },
        request: {
          headers: {
            'cookie': SECRETS[2],
            'authorization': SECRETS[3],
            'x-csrf-token': SECRETS[4],
          },
        },
        config: { SEARCH_WRITE_API_KEY: SECRETS[5] },
        list: [{ note: `sent to ${PERSONAL[1]} today` }],
      },
      'nested'
    )
    expect(lines).toHaveLength(1)
    for (const value of [...SECRETS, ...PERSONAL]) {
      expect(lines[0]).not.toContain(value)
    }
  })

  // Upstream text as a fallback warning still puts it into the message (the session cookie), and as pino copies it
  // from an error
  const UPSTREAM = `401 for ${PERSONAL[0]}: Bearer ${SECRETS[1]} rejected, retry ?access_token=${SECRETS[4]}`
  it.each([
    ['a message', (logger: pino.Logger) => logger.warn(`failed: ${UPSTREAM}`)],
    [
      'an error alone',
      (logger: pino.Logger) => logger.error(new Error(UPSTREAM)),
    ],
    [
      'an error object',
      (logger: pino.Logger) => logger.error({ err: new Error(UPSTREAM) }),
    ],
  ])('cleans upstream text that reaches the line through %s', (_, log) => {
    const { logger, lines } = bffLogger()
    log(logger)
    expect(JSON.parse(lines[0]!).msg).toMatch(
      /^(failed: 401 for \[REDACTED\]|Error$)/
    )
    for (const value of [PERSONAL[0], SECRETS[1], SECRETS[4]]) {
      expect(lines[0]).not.toContain(value)
    }
  })

  it.each([
    [
      'a plain object',
      { message: 'failed for Jane Doe +49 170 1234567', status: 400 },
      'Error',
    ],
    [
      'a plain object with a name',
      { name: 'HttpError', message: `failed for ${PERSONAL[2]}` },
      'HttpError',
    ],
  ])(
    'gives %s logged as err without a message its name, never its text',
    (_, err, msg) => {
      const { logger, lines } = bffLogger()
      logger.error({ err })
      expect(JSON.parse(lines[0]!).msg).toBe(msg)
      for (const value of [PERSONAL[2], '+49 170 1234567']) {
        expect(lines[0]).not.toContain(value)
      }
    }
  )

  it("keeps a BFF client error's status and correlation id from its text, nothing else of it", () => {
    const { logger, lines } = bffLogger()
    logger.error(
      {
        err: new Error(
          `409 Conflict for ${PERSONAL[2]} (BFF POST /cart, correlationId: 0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d)`
        ),
      },
      'Cart update failed'
    )
    expect(JSON.parse(lines[0]!).err).toEqual({
      status: 409,
      code: 'Error',
      correlationId: '0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d',
    })
    expect(lines[0]).not.toContain(PERSONAL[2])
    expect(lines[0]).not.toContain('/cart')
  })

  it('keeps the name of a TypeError and none of its text', () => {
    const { logger, lines } = bffLogger()
    logger.error(
      { err: new TypeError(`Cannot read ${PERSONAL[0]}`) },
      'Render failed'
    )
    expect(JSON.parse(lines[0]!).err).toEqual({ code: 'TypeError' })
    expect(lines[0]).not.toContain(PERSONAL[0])
  })

  it('keeps names, phones and street text of a failed call out of a warning logged with its error', () => {
    const { logger, lines } = bffLogger()
    const platformError = Object.assign(
      new Error(
        `Address of ${PERSONAL[2]} ${PERSONAL[3]}, ${PERSONAL[5]}, ${PERSONAL[4]} is invalid`
      ),
      { statusCode: 400, body: { errors: [{ code: 'InvalidInput' }] } }
    )
    logger.warn(
      { err: platformError },
      'Revoking the old session after a password change failed'
    )
    const line = JSON.parse(lines[0]!)
    expect(line.msg).toBe(
      'Revoking the old session after a password change failed'
    )
    expect(line.err).toEqual({ status: 400, code: 'InvalidInput' })
    for (const value of PERSONAL) {
      expect(lines[0]).not.toContain(value)
    }
  })

  it("reduces a warning's error to status and code through Nest's Logger, as the BFF logs it", () => {
    const { logger, lines } = bffLogger()
    Logger.overrideLogger(
      new PinoNestLogger(new PinoLogger({ pinoHttp: { logger } }), {})
    )
    const platformError = Object.assign(new Error(`${PERSONAL[2]} failed`), {
      statusCode: 400,
      body: { errors: [{ code: 'InvalidInput' }] },
    })
    new Logger('CustomerController').warn(
      { err: platformError },
      'Revoking the old session after a password change failed'
    )
    Logger.overrideLogger(new ConsoleLogger())
    expect(JSON.parse(lines[0]!)).toMatchObject({
      msg: 'Revoking the old session after a password change failed',
      context: 'CustomerController',
      err: { status: 400, code: 'InvalidInput' },
    })
    expect(lines[0]).not.toContain(PERSONAL[2])
  })

  it('keeps fields that only look like personal data', () => {
    const { logger, lines } = bffLogger()
    logger.info({
      product: { name: 'Blue shirt', productName: 'Blue shirt' },
      tokenType: 'Bearer',
      emailVerified: true,
      cartId: 'cart-1',
    })
    const line = JSON.parse(lines[0]!)
    expect(line.product).toEqual({
      name: 'Blue shirt',
      productName: 'Blue shirt',
    })
    expect(line.tokenType).toBe('Bearer')
    expect(line.emailVerified).toBe(true)
    expect(line.cartId).toBe('cart-1')
  })

  it('logs an SDK error as status and code only', () => {
    const { logger, lines } = bffLogger()
    const sdkError = Object.assign(
      new Error(`There is already a customer with email ${PERSONAL[0]}`),
      {
        name: 'BadRequest',
        statusCode: 400,
        // the platform client's own code is the status; the platform's code is in the body
        code: 400,
        body: { errors: [{ code: 'DuplicateField', value: PERSONAL[0] }] },
        originalRequest: {
          headers: { Authorization: SECRETS[3] },
          body: { password: SECRETS[0], token: SECRETS[1] },
        },
      }
    )
    logger.error({ err: sdkError }, 'Error resetting password')
    const line = JSON.parse(lines[0]!)
    expect(line.err).toEqual({ status: 400, code: 'DuplicateField' })
    for (const value of [...SECRETS, ...PERSONAL]) {
      expect(lines[0]).not.toContain(value)
    }
  })

  it('logs a plain error object under `error` as status and code, the name standing in for a missing code', () => {
    const { logger, lines } = bffLogger()
    logger.error({
      error: {
        name: 'HttpError',
        status: 503,
        headers: { authorization: SECRETS[3] },
      },
      wrapped: { cause: new TypeError(`fetch ${PERSONAL[0]} failed`) },
    })
    const line = JSON.parse(lines[0]!)
    expect(line.error).toEqual({ status: 503, code: 'HttpError' })
    expect(line.wrapped.cause).toEqual({ code: 'TypeError' })
  })

  it('keeps the correlation id on an integration line logged with the request logger', () => {
    const lines: string[] = []
    const middleware = pinoHttp(createLoggerConfig().pinoHttp as never, {
      write: (line: string) => lines.push(line),
    })
    const req = new IncomingMessage(new Socket())
    req.url = '/bff/auth/reset-password'
    const res = new ServerResponse(req)
    middleware(req, res)
    req.log.warn(
      { err: Object.assign(new Error('x'), { statusCode: 400 }) },
      'Error resetting password'
    )
    const line = JSON.parse(lines[0]!)
    expect(line.correlationId).toEqual(expect.any(String))
    expect(line.correlationId).toBe(res.getHeader(CORRELATION_ID_HEADER))
    expect(line.err).toEqual({ status: 400, code: 'Error' })
  })

  it.each([
    'password',
    'currentPassword',
    'passwd',
    'pwd',
    'token',
    'tokens',
    'tokenValue',
    'refresh_token',
    'secret',
    'clientSecrets',
    'apiKey',
    'x-api-key',
    'signingKey',
    'JWT_ENCRYPTION_KEY',
    'privateKey',
    'authorization',
    'proxy-authorization',
    'cookie',
    'cookies',
    'set-cookie',
    'email',
    'customerEmails',
    'phone',
    'phoneNumber',
    'mobile',
    'fax',
    'firstName',
    'last_name',
    'middleName',
    'fullName',
    'salutation',
    'dateOfBirth',
    'shippingAddress',
    'addresses',
    'streetName',
    'streetNumber',
    'additionalStreetInfo',
    'additionalAddressInfo',
    'building',
    'apartment',
    'postalCode',
    'pOBox',
    'city',
    'company',
    'department',
    'ip',
    'clientIp',
    'remoteIp',
    'x-forwarded-for',
    'x-real-ip',
    'forwarded',
    'userAgent',
    'user-agent',
  ])('censors the key %s', (key) => {
    const { logger, lines } = bffLogger()
    logger.info({ deep: { [key]: 'value-123' } })
    expect(JSON.parse(lines[0]!).deep).toEqual({ [key]: '[REDACTED]' })
  })

  it.each([
    'name',
    'productName',
    'tokenType',
    'emailVerified',
    'phoneVerified',
    'zip',
    'membership',
    'keyword',
    'country',
    'cartId',
    'addressType',
    'ipHash',
    'userAgentHash',
    'message',
  ])('keeps the key %s', (key) => {
    const { logger, lines } = bffLogger()
    logger.info({ deep: { [key]: 'value-123' } })
    expect(JSON.parse(lines[0]!).deep).toEqual({ [key]: 'value-123' })
  })

  it.each([
    ['JANE.DOE+shop@EXAMPLE.COM', '[REDACTED]'],
    [
      'https://x.test/?mail=jane@example.co.uk&a=1',
      'https://x.test/?mail=[REDACTED]&a=1',
    ],
    ['@nestjs/core@11.0.0', '@nestjs/core@11.0.0'],
    ['user@localhost', 'user@localhost'],
  ])('rewrites e-mail addresses in %s', (text, expected) => {
    const { logger, lines } = bffLogger()
    logger.info({ text })
    expect(JSON.parse(lines[0]!).text).toBe(expected)
  })

  it('scrubs a class instance like a plain object, and keeps a Date', () => {
    class Dto {
      email = PERSONAL[0]
      password = SECRETS[0]
      sku = 'A-1'
    }
    const { logger, lines } = bffLogger()
    logger.info({ dto: new Dto(), at: new Date(0) })
    const line = JSON.parse(lines[0]!)
    expect(line.dto).toEqual({
      email: '[REDACTED]',
      password: '[REDACTED]',
      sku: 'A-1',
    })
    expect(line.at).toBe('1970-01-01T00:00:00.000Z')
  })

  it('leaves a top-level class-instance req to its serializer', () => {
    class Req {
      id = 'req-1'
      url = '/bff/cart?token=abc'
      // IncomingMessage reads these through prototype getters, which a scrubbed copy would lose
      get method() {
        return 'GET'
      }
    }
    const { logger, lines } = bffLogger()
    logger.info({ req: new Req() })
    expect(JSON.parse(lines[0]!).req).toEqual({
      id: 'req-1',
      method: 'GET',
      path: '/bff/cart',
    })
  })

  it.each([
    [
      `409 Conflict for ${PERSONAL[2]} ${PERSONAL[3]}, ${PERSONAL[4]} (BFF POST /cart, correlationId: 0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d)`,
      '409 correlationId: 0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d',
    ],
    [
      `500 failed for ${PERSONAL[2]}; correlationId: ${PERSONAL[2]}-${PERSONAL[3]}`,
      '500',
    ],
    [`502 Bad Gateway for ${PERSONAL[2]}, ${PERSONAL[4]}`, '502'],
    [`upstream said: ${PERSONAL[2]} ${PERSONAL[4]} is locked`, '[REDACTED]'],
  ])('keeps only status and correlation id of %s', (error, expected) => {
    const { logger, lines } = bffLogger()
    logger.warn({ error })
    expect(JSON.parse(lines[0]!).error).toBe(expected)
  })

  it.each([
    ['retry ?access_token=abc', 'retry ?[REDACTED]'],
    ['retry ?accessToken=abc', 'retry ?[REDACTED]'],
    ['refreshToken=abc&x=1', '[REDACTED]&x=1'],
    ['sent x-api-key=abc', 'sent [REDACTED]'],
    ['sent api-key=abc', 'sent [REDACTED]'],
    ['Basic shirt out of stock', '[REDACTED] out of stock'],
    ['Basic YTpi rejected', '[REDACTED] rejected'],
    ['login?pwd=abc', 'login?[REDACTED]'],
    ['login?passwd=abc', 'login?[REDACTED]'],
    ['set passwords=abc', 'set [REDACTED]'],
    ['passwordless=1', 'passwordless=1'],
    ['sent Bearer abc1234', 'sent [REDACTED]'],
    ['sent Bearer eyJhbGciOiJIUzI1NiJ9abcdef', 'sent [REDACTED]'],
    ['Basic dXNlcjpwYXNz rejected', '[REDACTED] rejected'],
  ])('rewrites credentials in %s', (text, expected) => {
    const { logger, lines } = bffLogger()
    logger.info({ text })
    expect(JSON.parse(lines[0]!).text).toBe(expected)
  })

  it.each([
    [
      'a client answer (graphql-request)',
      Object.assign(new Error('x'), {
        name: 'ClientError',
        response: { status: 401 },
      }),
      { status: 401, code: 'ClientError' },
    ],
    [
      'a fetch system error',
      new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
      { code: 'ECONNREFUSED' },
    ],
    [
      "a client's wrapper when no answer came back, with the fetch failure on its error",
      {
        body: null,
        error: Object.assign(new Error('fetch failed'), {
          name: 'NetworkError',
          code: 'NetworkError',
          statusCode: 0,
          error: new TypeError('fetch failed', {
            cause: { code: 'ENOTFOUND' },
          }),
        }),
      },
      { status: 0, code: 'ENOTFOUND' },
    ],
  ])('logs %s with its status and code', (_, err, expected) => {
    const { logger, lines } = bffLogger()
    logger.error({ err })
    expect(JSON.parse(lines[0]!).err).toEqual(expected)
  })

  it('cuts cycles and runaway depth, but logs an object met twice side by side', () => {
    const { logger, lines } = bffLogger()
    const shared = { sku: 'A-1' }
    const cyclic: Record<string, unknown> = { id: 'c' }
    cyclic.self = cyclic
    let deep: Record<string, unknown> = { leaf: true }
    for (let i = 0; i < 12; i++) {
      deep = { next: deep }
    }
    logger.info({ a: shared, b: shared, cyclic, deep })
    const line = JSON.parse(lines[0]!)
    expect(line.b).toEqual({ sku: 'A-1' })
    expect(line.cyclic).toEqual({ id: 'c', self: '[REDACTED]' })
    expect(JSON.stringify(line.deep)).toContain('[REDACTED]')
    expect(JSON.stringify(line.deep)).not.toContain('leaf')
  })
})

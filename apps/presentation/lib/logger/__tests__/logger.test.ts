/**
 * @jest-environment node
 */
import { createLogger } from '../logger'

const SENSITIVE = [
  'hunter2-password',
  'refresh-token-value',
  'sid=cookie-value',
  'Bearer auth-header-value',
  'jane.doe@example.com',
  'other.person@example.org',
  'Jane',
  'Doe',
  '+49 30 1234567',
  'Hauptstrasse 5',
  '10115',
]

describe('storefront log lines', () => {
  it('keep no secret or personal data from a deeply nested object', () => {
    const lines: string[] = []
    const logger = createLogger({ write: (line: string) => lines.push(line) })
    logger.error(
      {
        checkout: {
          session: {
            customer: {
              credentials: {
                password: 'hunter2-password',
                refreshToken: 'refresh-token-value',
              },
              email: 'jane.doe@example.com',
              firstName: 'Jane',
              lastName: 'Doe',
              phone: '+49 30 1234567',
              billingAddress: {
                streetName: 'Hauptstrasse 5',
                postalCode: '10115',
              },
            },
          },
        },
        headers: {
          Cookie: 'sid=cookie-value',
          Authorization: 'Bearer auth-header-value',
        },
        error: 'BFF answered 400 for other.person@example.org',
      },
      'Checkout failed'
    )
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0]!).msg).toBe('Checkout failed')
    for (const value of SENSITIVE) {
      expect(lines[0]).not.toContain(value)
    }
  })

  it('cleans upstream text in the message', () => {
    const lines: string[] = []
    const logger = createLogger({ write: (line: string) => lines.push(line) })
    logger.warn(
      'BFF said 400 for jane.doe@example.com, Bearer auth-header-value'
    )
    expect(JSON.parse(lines[0]!).msg).toBe(
      'BFF said 400 for [REDACTED], [REDACTED]'
    )
  })

  it('scrubs the headers of a plain `req` object', () => {
    const lines: string[] = []
    const logger = createLogger({ write: (line: string) => lines.push(line) })
    logger.info({
      req: {
        headers: { cookie: 'sid=cookie-value', authorization: 'Bearer x' },
      },
    })
    expect(JSON.parse(lines[0]!).req.headers).toEqual({
      cookie: '[REDACTED]',
      authorization: '[REDACTED]',
    })
  })

  it('scrubs the headers of a plain `res` object', () => {
    const lines: string[] = []
    const logger = createLogger({ write: (line: string) => lines.push(line) })
    logger.info({ res: { headers: { 'set-cookie': 'sid=cookie-value' } } })
    expect(JSON.parse(lines[0]!).res.headers).toEqual({
      'set-cookie': '[REDACTED]',
    })
  })

  it('keeps only status and correlation id of an error text', () => {
    const lines: string[] = []
    const logger = createLogger({ write: (line: string) => lines.push(line) })
    logger.warn({
      error:
        '409 Conflict (BFF POST /cart, correlationId: 0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d) user@example.com',
    })
    expect(JSON.parse(lines[0]!).error).toBe(
      '409 correlationId: 0b6f3c1e-2d4a-4f8b-9c7d-1e2f3a4b5c6d'
    )
  })
})

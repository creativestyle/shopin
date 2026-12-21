import { createHmac } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PinoLogger } from 'nestjs-pino'
import type { Request } from 'express'
import type { AuthLogContext } from './auth-logging.types'

/**
 * Build request-derived fields for auth logs (ip, userAgent, correlationId).
 * Safe to call with undefined request.
 */
export function authLogContextFromRequest(
  req: Request | undefined
): Pick<AuthLogContext, 'ip' | 'userAgent' | 'correlationId'> {
  if (!req) {
    return {}
  }
  const forwarded = req.headers['x-forwarded-for']
  const ip =
    req.ip ||
    (typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim()
      : undefined) ||
    (req as Request & { connection?: { remoteAddress?: string } }).connection
      ?.remoteAddress
  return {
    ...(ip && { ip }),
    ...(req.headers['user-agent'] && { userAgent: req.headers['user-agent'] }),
    ...(req.id !== undefined && { correlationId: String(req.id) }),
  }
}

/**
 * Structured auth audit logging for security and compliance.
 *
 * Logs authentication-related events (login, logout, register, password change,
 * token refresh, etc.) with a consistent schema so they can be queried and
 * alerted on (e.g. in GCP Logging: jsonPayload.auth.action, jsonPayload.auth.outcome).
 *
 * Do not log passwords, tokens, or other secrets. Scrubbing is handled by the
 * base Pino config; this service only adds structured auth fields. IP and user
 * agent are logged as keyed hashes (same value, same hash), never raw.
 */
@Injectable()
export class AuthLoggerService {
  /** A key of its own for log hashes, derived from the signing key, so no log line is an HMAC under that key. */
  private readonly hashKey: Buffer

  constructor(
    private readonly logger: PinoLogger,
    config: ConfigService
  ) {
    this.hashKey = createHmac(
      'sha256',
      config.getOrThrow<string>('JWT_SIGNING_KEY')
    )
      .update('auth-log-hash')
      .digest()
  }

  /** HMAC-SHA256 under the log hash key, shortened: the same value gives the same hash across restarts and pods. */
  private hash(value: string | undefined): string | undefined {
    return value
      ? createHmac('sha256', this.hashKey)
          .update(value)
          .digest('hex')
          .slice(0, 16)
      : undefined
  }

  /**
   * Log an auth event. Use from auth controllers and interceptors.
   * Failures are logged at warn level; success at info.
   */
  log(ctx: AuthLogContext): void {
    const authPayload = {
      auth: {
        action: ctx.action,
        outcome: ctx.outcome,
        ...(ctx.userId !== undefined && { userId: ctx.userId }),
        ...(ctx.outcome === 'failure' && { reason: ctx.reason }),
        ipHash: this.hash(ctx.ip),
        userAgentHash: this.hash(ctx.userAgent),
        ...(ctx.correlationId !== undefined && {
          correlationId: ctx.correlationId,
        }),
        ...(ctx.metadata !== undefined &&
          ctx.metadata !== null && { metadata: ctx.metadata }),
      },
    }

    if (ctx.outcome === 'failure') {
      this.logger.warn(authPayload, `Auth ${ctx.action} failed`)
    } else {
      this.logger.info(authPayload, `Auth ${ctx.action} success`)
    }
  }
}

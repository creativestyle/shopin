import {
  applyDecorators,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { BOT_PROTECTION_TOKEN_HEADER_NAME } from '@config/constants'
import {
  CHALLENGE_REQUIRED,
  type BotProtectedAction,
} from '@core/contracts/auth/bot-protection'
import { LoginRequestSchema } from '@core/contracts/auth/login'
import {
  AuthLoggerService,
  authLogContextFromRequest,
} from '../../common/auth-logging'
import { FrontendSafeException } from '../../common/errors/frontend-safe.exception'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { serves } from '../../shop/shop'
import { SignInAttempts } from './sign-in-attempts'

const ACTION = 'botProtectedAction'

/**
 * Refuses a request whose challenge the shop's bot protection does not accept: 400 `challengeRequired`, decided before
 * the address is looked at. Sign-in asks only after failed attempts. A shop without the category passes; a vendor that
 * does not answer refuses with its own 502, 503 or 504.
 */
@Injectable()
export class BotProtectionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSourceFactory: DataSourceFactory,
    private readonly signInAttempts: SignInAttempts,
    private readonly authLogger: AuthLoggerService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!serves('bot-protection')) {
      return true
    }
    const request = context.switchToHttp().getRequest<Request>()
    const action = this.reflector.get<BotProtectedAction>(
      ACTION,
      context.getHandler()
    )
    if (action === 'login' && !this.signInNeedsChallenge(request.body)) {
      return true
    }
    const { botProtectionService } = this.dataSourceFactory.getServices()
    const token = request.header(BOT_PROTECTION_TOKEN_HEADER_NAME)
    if (await botProtectionService.verify(token, action)) {
      return true
    }
    // No address, client or user agent, not even hashed: only which request it was
    const { correlationId } = authLogContextFromRequest(request)
    this.authLogger.log({
      action,
      outcome: 'failure',
      reason: 'bot_challenge_failed',
      correlationId,
    })
    throw new FrontendSafeException(CHALLENGE_REQUIRED)
  }

  /** Counts the attempt. An invalid body is none: the route's own validation refuses it next. */
  private signInNeedsChallenge(body: unknown): boolean {
    const { data } = LoginRequestSchema.safeParse(body)
    return !!data && this.signInAttempts.start(data.email)
  }
}

/**
 * The route needs a solved challenge for the action. Goes above `@UseCsrfGuard()`: guards run from the lowest
 * decorator up, so a request without a CSRF token does not use up its challenge.
 */
export const BotProtected = (action: BotProtectedAction) =>
  applyDecorators(SetMetadata(ACTION, action), UseGuards(BotProtectionGuard))

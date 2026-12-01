import {
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { readsOf } from '@core/integration-kit/core'
import { currentProviders } from './providers'

/**
 * Every route, before its handler: a category the controller reads (`@Reads`) that is unavailable for this request
 * (its credentials check failed at start, or a delegate cannot serve) answers 503. The port of such a category stays
 * built (the BFF starts, `/bff/capabilities` says why), but no route reaches it, so no caller works with a provider
 * that is not there. The body says only which category: the reason's detail is in the start-up log.
 * A handler marked `@ServesWhileUnavailable()` is let through: it must work without the provider (sign-out).
 */
@Injectable()
export class ServingGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (
      this.reflector.get<boolean>(
        SERVES_WHILE_UNAVAILABLE,
        context.getHandler()
      )
    ) {
      return true
    }
    const { unavailable } = currentProviders()
    const reads = [
      ...(readsOf(context.getClass()) ?? []),
      ...(this.reflector.get<string[]>(READS_IF_SERVED, context.getClass()) ??
        []),
    ]
    const down = reads.filter((category) => unavailable[category])
    if (down.length) {
      // the error filter names the categories in the body (HttpErrorFilter)
      throw new ServiceUnavailableException({
        message: `${down.join(', ')} unavailable`,
        categories: down,
      })
    }
    return true
  }
}

const SERVES_WHILE_UNAVAILABLE = 'shopin:serves-while-unavailable'
const READS_IF_SERVED = 'shopin:reads-if-served'

/**
 * A category a controller reads only when the shop configures it (product search reads `search` when a search
 * integration is configured, else the commerce port's own search). `ServingGuard` answers 503 when it is unavailable;
 * unlike `@Reads`, it does not keep the controller from mounting on a shop without it.
 */
export const ReadsIfServed = (...categories: string[]) =>
  SetMetadata(READS_IF_SERVED, categories)

/**
 * Marks a handler that works while a category it reads is unavailable, so `ServingGuard` lets it through. Only for a
 * handler that never needs the provider to answer: sign-out clears SHOPin's session first and ignores the provider.
 */
export const ServesWhileUnavailable = () =>
  SetMetadata(SERVES_WHILE_UNAVAILABLE, true)

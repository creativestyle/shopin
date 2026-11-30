import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import type { PortError } from '@core/integration-kit'
import { translatePortErrors } from '@core/integration-kit/core'

/** The fixed message per status when the integration gives none: never the platform's own text. */
const EXCEPTIONS: Record<
  PortError['status'],
  (message?: string) => HttpException
> = {
  400: (m) => new BadRequestException(m ?? 'The request cannot be served'),
  401: (m) => new UnauthorizedException(m ?? 'Authentication failed'),
  403: (m) => new ForbiddenException(m ?? 'Not allowed'),
  404: (m) => new NotFoundException(m ?? 'Not found'),
  409: (m) => new ConflictException(m ?? 'Changed meanwhile, try again'),
  502: (m) => new BadGatewayException(m ?? 'The platform failed'),
  503: (m) =>
    new ServiceUnavailableException(m ?? 'The platform is unavailable'),
  504: (m) =>
    new GatewayTimeoutException(m ?? 'The platform did not answer in time'),
}

/**
 * The port as the BFF serves it: the kit's `translatePortErrors` (the integration's `errors`, then the vendor-neutral
 * network check; sign-in flows get only 502–504), each meaning thrown as the matching Nest exception with the
 * platform's error as `cause`, and a Nest exception the port threw kept as it is. So the BFF's error filter sees Nest
 * exceptions only, never a vendor's error shape.
 */
export function withPortErrors<P>(
  port: P,
  category: string,
  errors: ((error: unknown) => PortError | undefined) | undefined
): P {
  return translatePortErrors(port, category, {
    errors,
    keep: (error) => error instanceof HttpException,
    raise: (meaning, cause) => {
      const make = EXCEPTIONS[meaning.status]
      if (!make) {
        return cause
      }
      const exception = make(meaning.message)
      ;(exception as { cause?: unknown }).cause = cause
      return exception
    },
  })
}

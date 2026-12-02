import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { ClassifyError, PortErrorKind } from '@core/integration-kit'

const EXCEPTIONS: Record<
  PortErrorKind,
  new (message: string, options: { cause: unknown }) => HttpException
> = {
  'not-found': NotFoundException,
  'conflict': ConflictException,
  'bad-request': BadRequestException,
  'bad-gateway': BadGatewayException,
  'unavailable': ServiceUnavailableException,
  'timeout': GatewayTimeoutException,
}

/** The platform's message goes to the log only: the BFF answers each status with a fixed body. */
export function portError(kind: PortErrorKind, cause: unknown): HttpException {
  // A client may throw a plain `{ error }` wrapper when no answer came back
  const source =
    cause instanceof Error
      ? cause
      : ((cause as { error?: unknown })?.error ?? cause)
  const message = source instanceof Error ? source.message : String(source)
  return new EXCEPTIONS[kind](message, { cause })
}

/**
 * A port's services, each method's errors passed through the integration's `classify`. Calls inside the
 * integration don't go through here, so its own checks keep seeing the platform's errors.
 */
export function translateErrors<T extends object>(
  services: T,
  classify: ClassifyError
): T {
  const translate = (error: unknown) => {
    const kind = error instanceof HttpException ? undefined : classify(error)
    return kind ? portError(kind, error) : error
  }
  const wrap = (service: object) =>
    new Proxy(service, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property)
        if (typeof value !== 'function') {
          return value
        }
        return (...args: unknown[]) => {
          try {
            const result: unknown = value.apply(target, args)
            return result instanceof Promise
              ? result.catch((error: unknown) => {
                  throw translate(error)
                })
              : result
          } catch (error) {
            throw translate(error)
          }
        }
      },
    })
  return Object.fromEntries(
    Object.entries(services).map(([name, service]) => [
      name,
      wrap(service as object),
    ])
  ) as T
}

/** The port as the BFF uses it: whatever services it hands out, with their errors translated. */
export function translatePort<P extends object>(
  port: P,
  classify: ClassifyError
): P {
  return new Proxy(port, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property)
      return typeof value === 'function'
        ? () => translateErrors(value.call(target) as object, classify)
        : value
    },
  })
}

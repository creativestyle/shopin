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
  // fetch puts the system error (ECONNREFUSED, ENOTFOUND) in its cause, on the fetch error a client may wrap as
  // `error`; only that code is logged, since a platform's error may carry the request with its Authorization header
  type Fetched = { cause?: { code?: unknown } }
  const code =
    (source as Fetched)?.cause?.code ??
    (source as { error?: Fetched })?.error?.cause?.code
  return new EXCEPTIONS[kind](
    typeof code === 'string' ? `${message} (${code})` : message,
    { cause }
  )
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
    if (error instanceof HttpException) {
      return error
    }
    try {
      const kind = classify(error)
      return kind ? portError(kind, error) : error
    } catch {
      // A classifier bug must not hide the platform's error
      return error
    }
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
            return typeof (result as PromiseLike<unknown> | null)?.then ===
              'function'
              ? Promise.resolve(result).catch((error: unknown) => {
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

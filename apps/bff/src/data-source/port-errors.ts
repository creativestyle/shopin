import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import {
  PlatformAnswerError,
  type ClassifyError,
  type PortErrorKind,
} from '@core/integration-kit'
import {
  unavailableCode,
  type CapabilityCategory,
} from '@core/contracts/capabilities/capabilities'

const EXCEPTIONS: Record<
  PortErrorKind,
  new (message: string, options: { cause: unknown }) => HttpException
> = {
  'not-found': NotFoundException,
  'conflict': ConflictException,
  'bad-request': BadRequestException,
  'bad-gateway': BadGatewayException,
  'unavailable': ServiceUnavailableException,
  'rate-limited': ServiceUnavailableException,
  'timeout': GatewayTimeoutException,
}

/** The kinds a circuit breaker counts: the platform failed. A rate limit is a refusal, and so is every 4xx. */
const FAILURES = new Set<PortErrorKind>([
  'bad-gateway',
  'unavailable',
  'timeout',
])
const platformFailures = new WeakSet<HttpException>()

/** Whether `portError` built this exception from a platform failure (never one an integration threw itself). */
export const isPlatformFailure = (error: unknown): boolean =>
  error instanceof HttpException && platformFailures.has(error)

/**
 * The platform's message stays on the exception: the BFF answers each status with a fixed body (the message shows only
 * as the opt-in BFF_ERROR_DETAILS detail), and the log line carries the cause's status and code, never the message.
 */
export function portError(kind: PortErrorKind, cause: unknown): HttpException {
  // A client may throw a plain `{ error }` wrapper when no answer came back
  const source =
    cause instanceof Error
      ? cause
      : ((cause as { error?: unknown })?.error ?? cause)
  const message = source instanceof Error ? source.message : String(source)
  // fetch puts the system error (ECONNREFUSED, ENOTFOUND) in its cause, on the fetch error a client may wrap as
  // `error`; the log line carries only the cause's status and that code (as `upstream`), never this message
  type Fetched = { cause?: { code?: unknown } }
  const code =
    (source as Fetched)?.cause?.code ??
    (source as { error?: Fetched })?.error?.cause?.code
  const exception = new EXCEPTIONS[kind](
    typeof code === 'string' ? `${message} (${code})` : message,
    { cause }
  )
  if (FAILURES.has(kind)) {
    platformFailures.add(exception)
  }
  return exception
}

/**
 * A port's services, each method's errors passed through the integration's `classify`, when it has one. An answer that
 * does not match its schema is a 502 with or without it, and no failure for the breaker: the platform did answer. Calls
 * inside the integration don't go through here, so its own checks keep seeing the platform's errors.
 */
export function translateErrors<T extends object>(
  services: T,
  classify?: ClassifyError
): T {
  const translate = (error: unknown) => {
    if (error instanceof HttpException) {
      return error
    }
    if (error instanceof PlatformAnswerError) {
      return new BadGatewayException(error.message, { cause: error })
    }
    try {
      const kind = classify?.(error)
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

/** The port with whatever services it hands out passed through `wrap`. */
export function wrapPort<P extends object>(
  port: P,
  wrap: (services: object) => object
): P {
  return new Proxy(port, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property)
      return typeof value === 'function'
        ? () => wrap(value.call(target) as object)
        : value
    },
  })
}

/** Services whose every method is called through `through`. */
export function throughMethods(
  services: object,
  through: (call: () => unknown) => unknown
): object {
  return Object.fromEntries(
    Object.entries(services).map(([name, service]) => [
      name,
      new Proxy(service as object, {
        get(target, property) {
          const value: unknown = Reflect.get(target, property)
          return typeof value === 'function'
            ? (...args: unknown[]) => through(() => value.apply(target, args))
            : value
        },
      }),
    ])
  )
}

/** The 503 of a category that is not served now, naming only the category. */
export const unavailable = (category: CapabilityCategory) =>
  new ServiceUnavailableException({
    message: `${category} is unavailable`,
    code: unavailableCode(category),
  })

/** The port as the BFF uses it: whatever services it hands out, with their errors translated. */
export function translatePort<P extends object>(
  port: P,
  classify?: ClassifyError
): P {
  return wrapPort(port, (services) => translateErrors(services, classify))
}

/**
 * The port of a category whose platform rejected the credentials at start: every service method answers 503,
 * naming only the category, and nothing reaches the platform.
 */
export function refusePort<P extends object>(
  port: P,
  category: CapabilityCategory
): P {
  return wrapPort(port, (services) =>
    throughMethods(services, () => {
      throw unavailable(category)
    })
  )
}

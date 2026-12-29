import 'server-only'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import {
  CORRELATION_ID_COOKIE,
  CORRELATION_ID_HEADER,
  SYNTHETIC_TRAFFIC_HEADER,
  SYNTHETIC_TRAFFIC_VALUE,
} from '@config/constants'
import {
  generateCorrelationId,
  isValidCorrelationId,
} from '@core/logger-config'
import { logger } from './logger'

/** Correlation ID from x-correlation-id header, then correlationId cookie, then generated. User-provided values are validated to avoid log pollution. */
export async function getCorrelationId(): Promise<string> {
  try {
    const headersList = await headers()
    const fromHeader = headersList.get(CORRELATION_ID_HEADER)
    if (fromHeader && isValidCorrelationId(fromHeader)) {
      return fromHeader
    }
    const cookieStore = await cookies()
    const fromCookie = cookieStore.get(CORRELATION_ID_COOKIE)?.value
    if (fromCookie && isValidCorrelationId(fromCookie)) {
      return fromCookie
    }
  } catch {
    // Unavailable at build time
  }
  return generateCorrelationId()
}

/** Whether the incoming request carries the synthetic-traffic marker (false at build time). */
export async function isSyntheticRequest(): Promise<boolean> {
  try {
    return (
      (await headers()).get(SYNTHETIC_TRAFFIC_HEADER) ===
      SYNTHETIC_TRAFFIC_VALUE
    )
  } catch {
    return false
  }
}

/** Logger for one request's per-user server code: binds `synthetic: true` on marked requests. Cached and ISR code keeps `logger`. */
export const getRequestLogger = cache(async () =>
  (await isSyntheticRequest()) ? logger.child({ synthetic: true }) : logger
)

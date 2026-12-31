import { markDegraded } from '@core/logger-config/request-record'
import { cookies } from 'next/headers'
import { createBffFetchWithCookies } from '@/lib/bff/core/bff-fetch-server-with-cookies'
import { getRequestLogger } from '@/lib/logger'
import { requestAuthId } from '@/lib/variant/request-auth'
import { SESSION_COOKIE_NAME, hasLiveAccessToken } from '@config/constants'
import { CustomerService } from './lib/customer-bff-service'

/** `unknown` leaves the decision to the client guard. */
export type ServerSession = 'signed-in' | 'signed-out' | 'unknown'

/** Signed-in state for Server Components, read from the request cookies via the BFF. */
export async function getServerSession(): Promise<ServerSession> {
  const requestCookies = (await cookies()).getAll()
  const session = requestCookies.find(
    (cookie) => cookie.name === SESSION_COOKIE_NAME
  )

  if (!session) {
    return 'signed-out'
  }
  if (!hasLiveAccessToken(session.value, requestAuthId())) {
    // Refresh-only session: the BFF would refresh via a Set-Cookie the browser never gets
    return 'unknown'
  }

  try {
    const bffFetch = await createBffFetchWithCookies(requestCookies)
    const customer = await new CustomerService(bffFetch).getCurrentCustomer()
    return customer ? 'signed-in' : 'signed-out'
  } catch (error) {
    markDegraded()
    const log = await getRequestLogger()
    log.warn({ err: error }, 'Server session: customer fetch failed')
    return 'unknown'
  }
}

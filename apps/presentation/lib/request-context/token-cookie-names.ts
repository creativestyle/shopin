import { getTokenCookieNames, type DataSource } from '@config/constants'
import { getRequestVariant } from './variant'

/** The token cookies the BFF reads for this request's data source; call after initRouteContext. */
export function getRequestTokenCookieNames() {
  return getTokenCookieNames(
    getRequestVariant()?.dataSource as DataSource | undefined
  )
}

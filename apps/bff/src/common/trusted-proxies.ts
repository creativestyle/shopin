import { isIP } from 'node:net'
import type { Express } from 'express'

/** Express's names for private address ranges. */
const RANGE_NAMES = ['loopback', 'linklocal', 'uniquelocal']

/**
 * Makes `req.ip`, which rate limits count and auth logs hash, the client's address behind the proxies that `value`
 * (BFF_TRUSTED_PROXIES) lists: the last X-Forwarded-For entry that is not one of them. The header counts only on a
 * connection from a listed address. Unset or blank: it never does. Express alone would read a hop count as an address.
 */
export function trustProxies(app: Express, value: string | undefined): void {
  if (!value?.trim()) {
    return
  }
  for (const entry of value.split(',').map((part) => part.trim())) {
    try {
      if (!RANGE_NAMES.includes(entry) && !isIP(entry.split('/')[0]!)) {
        throw new Error('not an IP address')
      }
      app.set('trust proxy', entry)
    } catch (cause) {
      throw new Error(
        `BFF_TRUSTED_PROXIES: "${entry}" is not an address, a CIDR range or one of ${RANGE_NAMES.join(', ')}`,
        { cause }
      )
    }
  }
  app.set('trust proxy', value)
}

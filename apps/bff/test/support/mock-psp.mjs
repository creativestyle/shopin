// The mock psp's records, read from the instance the built BFF loaded (the same CommonJS file, so Node's module cache).
import { createRequire } from 'node:module'

/** The mock psp's refunds of the payment (none or one); call it inside a case, so a setup without the mock skips. */
export function refundsOf(paymentId) {
  const shop = createRequire(import.meta.url).resolve('@config/shop')
  return createRequire(shop)('@integrations/mock-psp').refundsOf(paymentId)
}

/**
 * Next refreshes a stale cached read after the response, without the caller's signal. The limit instrumentation.ts puts
 * on every fetch must reach that call: only a built server shows whether it does.
 */

import { test, expect } from '../../fixtures'
import { startStaleStorefront } from '../../helpers/stale-storefront'

test.describe('Refresh of a stale cached read', () => {
  test(
    'closes its connection to a BFF that never answers',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async () => {
      const storefront = await startStaleStorefront()
      try {
        // The server starts first
        await expect.poll(storefront.cartStatus, { timeout: 20_000 }).toBe(200)

        storefront.hangBff()
        // Answered from the stale reads, each refreshed behind it
        expect(await storefront.cartStatus()).toBe(200)

        await expect.poll(() => storefront.held().opened).toBeGreaterThan(0)
        // Longer than the server's 3 s limit
        await expect
          .poll(() => storefront.held().open, { timeout: 10_000 })
          .toBe(0)
      } finally {
        await storefront.stop()
      }
    }
  )
})

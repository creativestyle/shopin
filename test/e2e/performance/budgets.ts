/**
 * The storefront's JavaScript budgets, in one place. Both CI checks read them:
 *
 * - `smoke/js-budget.spec.ts`: the JavaScript a browser downloads on the first
 *   load of the home, category, product, cart and checkout pages (shop build).
 * - `performance/check-chunks.ts` (`npm run budget:chunks -w @test/e2e`): every
 *   client chunk of the production build.
 *
 * Sizes are gzipped here (level 9), so they do not depend on how a server
 * compresses; kB is 1000 bytes. To change a budget, change the number below and
 * say why in the pull request. To see what a route loads:
 * `npm run analyze -w @apps/presentation`.
 */

import { gzipSync } from 'node:zlib'

export const KB = 1000

/**
 * First-load JavaScript per route: the scripts that arrive before `load`
 * (chunks loaded later, such as next/dynamic ones, fall under CHUNK_JS_KB).
 * Set to today's size rounded up, so a page that grows fails; the target is 200 kB.
 */
export const ROUTE_FIRST_LOAD_JS_KB = 420

/** Any single client chunk. */
export const CHUNK_JS_KB = 100

/** Size of `body` gzipped at level 9, in bytes. */
export const gzippedBytes = (body: Buffer) =>
  gzipSync(body, { level: 9 }).length

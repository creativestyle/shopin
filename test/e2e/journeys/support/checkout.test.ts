/**
 * A deployed run places no orders: without E2E_ALLOW_ORDERS=1 the helper that
 * places one refuses before it touches the cart. `npm run test` sets
 * E2E_STOREFRONT_URL, which makes this a deployed run.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { placeOrderThroughBff } from './checkout'

test('placeOrderThroughBff refuses on a deployed stack', async () => {
  await assert.rejects(
    placeOrderThroughBff({} as Page),
    /tag this test @places-order/
  )
})

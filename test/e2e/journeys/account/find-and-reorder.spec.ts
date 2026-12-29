/**
 * Find and reorder a past order: a customer with two orders finds the earlier
 * one by its number and orders it again, which puts every line back in the
 * cart at its variant and quantity.
 */

import { bffApi, cartLineItems } from '../support/bff-api'
import {
  fillCartWithVariantAndQuantity,
  placeOrderThroughBff,
} from '../support/checkout'
import { expect, freshAccountTest as test } from '../support/fixtures'
import {
  expectOrderList,
  expectReorderedSheet,
  filterOrdersByNumber,
  openRoute,
  orderHistoryPage,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

test.describe(
  'Find and reorder a past order',
  { tag: ['@account', '@sign-in', '@mock-psp', '@places-order'] },
  () => {
    test(
      'customer finds an earlier order by its number and orders every line again',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page }) => {
        test.skip(
          !TEST_DATA.multiVariantProduct,
          'the test data names no product with several variants'
        )
        const api = bffApi(page.context().request)
        const { lines, pickedVariantId } =
          await fillCartWithVariantAndQuantity(page)
        const orderedLines = await cartLineItems(api)
        expect(
          orderedLines,
          'the picked variant, in two pieces'
        ).toContainEqual(
          expect.objectContaining({ variantId: pickedVariantId, quantity: 2 })
        )
        expect(
          orderedLines.every(({ variantId }) => variantId),
          'every line names its variant'
        ).toBe(true)
        const orderNumber = await placeOrderThroughBff(page, {
          keepCart: true,
        })
        const laterOrderNumber = await placeOrderThroughBff(page)

        await openRoute(page, ROUTES.accountOrders)
        await expectOrderList(page, [laterOrderNumber, orderNumber])
        await filterOrdersByNumber(page, orderNumber)
        await expectOrderList(page, [orderNumber])

        await orderHistoryPage.orderAgain(page, orderNumber).click()
        await expectReorderedSheet(page, lines)
        await expect
          .poll(() => cartLineItems(api), { message: 'reordered cart lines' })
          .toEqual(orderedLines)
      }
    )
  }
)

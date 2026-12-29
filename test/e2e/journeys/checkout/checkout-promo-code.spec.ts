/**
 * Checkout promo code: a guest on the payment step applies a code off
 * shipping, and the checkout summary strikes through the delivery method's
 * price, charges the reduced one and lowers the total by the difference.
 */

import { walkGuestCheckoutToPayment } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  applyPromoCode,
  checkoutPages,
  expectDiscountedCheckoutShipping,
  expectSummaryAmounts,
  promoCodeSection,
  readSummaryAmounts,
  readSummaryRow,
  summaryRow,
} from '../support/pages'
import { TEST_DATA, uniqueEmail } from '../support/test-data'

test.describe('Checkout promo code', { tag: '@checkout' }, () => {
  test(
    'a promo code on shipping strikes through the shipping price in the checkout summary and lowers the total',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const { code, shippingPrice } = TEST_DATA.shippingDiscountCode
      await walkGuestCheckoutToPayment(page, {
        email: uniqueEmail('shipping-code'),
      })
      const summary = checkoutPages.orderSummary(page)
      const amounts = await readSummaryAmounts(summary)
      const price = await readSummaryRow(summary, 'cart.summary.shipping')
      const reducedPrice = shippingPrice(price)
      expect(
        reducedPrice,
        'the test-data delivery method must charge this cart for shipping'
      ).toBeLessThan(price)

      await applyPromoCode(page, code)

      await expect(promoCodeSection.applied(page, code)).toBeVisible()
      await expectDiscountedCheckoutShipping(page, { price, reducedPrice })
      await expect(summaryRow(summary, 'cart.summary.discount')).toBeHidden()
      await expectSummaryAmounts(summary, {
        ...amounts,
        total: amounts.total - (price - reducedPrice),
      })
    }
  )
})

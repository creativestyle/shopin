/**
 * Cart edit and promo code: a guest changes a line's quantity, removes the
 * last line and lands on the empty cart, and applies, mistypes and removes a
 * promo code, each time checking what the cart's summary charges.
 */

import { applyDiscountCode, bffApi } from '../support/bff-api'
import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  applyPromoCode,
  cartPage,
  expectHomePage,
  expectSummaryAmounts,
  layout,
  promoCodeSection,
  readCartLineNames,
  readSummaryAmounts,
  removeCartLine,
  summaryRow,
} from '../support/pages'
import { t } from '../support/i18n'
import { INVALID_DISCOUNT_CODE, TEST_DATA } from '../support/test-data'

test.describe('Cart edit and promo code', { tag: '@cart' }, () => {
  test(
    'changing a line quantity updates the totals',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      await addProductToCart(page)
      const [name] = await readCartLineNames(page, 1)
      const { subtotal } = await readSummaryAmounts(layout.main(page))

      await cartPage.increaseLineQuantity(page, name, 2).click()

      await expect(cartPage.lineQuantity(page, name)).toHaveValue('2')
      await expect(cartPage.heading(page, 2)).toBeVisible()
      await expectSummaryAmounts(layout.main(page), {
        subtotal: 2 * subtotal,
        discount: 0,
        orderDiscount: 0,
        total: 2 * subtotal,
      })
    }
  )

  test(
    'removing the last line shows the empty cart with a way back',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      await addProductToCart(page)
      const [name] = await readCartLineNames(page, 1)

      await removeCartLine(page, name)

      await expect(cartPage.heading(page, 0)).toBeVisible()
      await expect(cartPage.emptyMessage(page)).toBeVisible()
      await expect(cartPage.lines(page)).toHaveCount(0)

      await cartPage.continueShopping(page).click()
      await expectHomePage(page)
    }
  )

  test(
    'a valid promo code adds a discount line and lowers the total',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const { code, discount } = TEST_DATA.discountCode
      await addProductToCart(page)
      await readCartLineNames(page, 1)
      const { subtotal } = await readSummaryAmounts(layout.main(page))

      await applyPromoCode(page, code)

      await expect(promoCodeSection.status(page)).toHaveText(
        t('cart.promoCode.success')
      )
      await expect(promoCodeSection.applied(page, code)).toBeVisible()
      await expectSummaryAmounts(layout.main(page), {
        subtotal,
        discount: discount(subtotal),
        orderDiscount: 0,
        total: subtotal - discount(subtotal),
      })
    }
  )

  test(
    'a promo code on the order total shows an order discount and lowers the total',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const { code, discount } = TEST_DATA.orderDiscountCode
      await addProductToCart(page)
      await readCartLineNames(page, 1)
      const { subtotal } = await readSummaryAmounts(layout.main(page))

      await applyPromoCode(page, code)

      await expect(promoCodeSection.applied(page, code)).toBeVisible()
      await expectSummaryAmounts(layout.main(page), {
        subtotal,
        discount: 0,
        orderDiscount: discount(subtotal),
        total: subtotal - discount(subtotal),
      })
    }
  )

  test(
    'an invalid promo code shows an error and keeps the total',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      await addProductToCart(page)
      await readCartLineNames(page, 1)
      const amounts = await readSummaryAmounts(layout.main(page))

      await applyPromoCode(page, INVALID_DISCOUNT_CODE)

      await expect(promoCodeSection.error(page)).toHaveText(
        t('cart.promoCode.errors.invalid')
      )
      await expect(promoCodeSection.input(page)).toHaveValue(
        INVALID_DISCOUNT_CODE
      )
      await expect(
        summaryRow(layout.main(page), 'cart.summary.discount')
      ).toBeHidden()
      await expectSummaryAmounts(layout.main(page), amounts)
    }
  )

  test(
    'removing a promo code takes its discount off the total',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const { code } = TEST_DATA.discountCode
      await addProductToCart(page)
      await applyDiscountCode(bffApi(page.context().request), code)
      await readCartLineNames(page, 1)
      await expect(promoCodeSection.applied(page, code)).toBeVisible()
      const { subtotal } = await readSummaryAmounts(layout.main(page))

      await promoCodeSection.remove(page, code).click()

      await expect(promoCodeSection.status(page)).toHaveText(
        t('cart.promoCode.removed')
      )
      await expect(promoCodeSection.input(page)).toBeVisible()
      await expect(
        summaryRow(layout.main(page), 'cart.summary.discount')
      ).toBeHidden()
      await expectSummaryAmounts(layout.main(page), {
        subtotal,
        discount: 0,
        orderDiscount: 0,
        total: subtotal,
      })
    }
  )
})

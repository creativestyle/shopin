/**
 * Cart error states of a failing BFF, forced through the fault proxy: a cart
 * that does not load, an add to cart answered 500 or 429, and a quantity change
 * that is not saved. The shopper reads a translated message without technical
 * detail, and the same step works once the BFF answers.
 */

import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  addToBasket,
  addToCartDialog,
  cartPage,
  errorToast,
  expectNoTechnicalDetail,
  findProductUrl,
  openRoute,
  productPage,
  readCartLineNames,
} from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe('Cart the BFF fails', { tag: '@cart' }, () => {
  test(
    'a cart that does not load shows its message, not the empty cart, and its line once the BFF answers and the shopper reloads',
    { tag: TAGS },
    async ({ page, faults }) => {
      await addProductToCart(page)
      await faults.fail(BFF_ROUTES.cart, { method: 'GET' })

      await openRoute(page, ROUTES.cart)

      await expect(cartPage.loadError(page)).toBeVisible()
      await expect(cartPage.emptyMessage(page)).toHaveCount(0)
      await expect(cartPage.lines(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await page.reload()
      await expect(cartPage.heading(page, 1)).toBeVisible()
      await expect(cartPage.lines(page)).toHaveCount(1)
      await expect(cartPage.loadError(page)).toHaveCount(0)
    }
  )

  for (const { status, says, message } of [
    {
      status: 500,
      says: 'it could not be added',
      message: errorToast.addToCart,
    },
    {
      status: 429,
      says: 'there were too many requests',
      message: errorToast.tooManyRequests,
    },
  ]) {
    test(
      `adding to the cart answered ${status} says ${says}, is not repeated by itself, and works once the BFF answers and the shopper presses again`,
      { tag: TAGS },
      async ({ page, faults }) => {
        await openRoute(page, await findProductUrl(page))
        await faults.fail(BFF_ROUTES.cartItems, { method: 'POST', status })

        await productPage.addToBasket(page).click()

        await expect(message(page)).toBeVisible()
        await expect(addToCartDialog.dialog(page)).toHaveCount(0)
        await expect(productPage.addToBasket(page)).toBeEnabled()
        await expectNoTechnicalDetail(page, status)
        expect(await faults.totalHits(), 'add-to-cart requests').toBe(1)

        await faults.reset()
        await addToBasket(page)
        await expect(addToCartDialog.dialog(page, 1)).toBeVisible()
      }
    )
  }

  test(
    'a quantity change that is not saved says so and shows the earlier quantity again, and is saved once the BFF answers and the shopper repeats it',
    { tag: TAGS },
    async ({ page, faults }) => {
      await addProductToCart(page)
      const [name] = await readCartLineNames(page, 1)
      await faults.fail(BFF_ROUTES.cartItems, { method: 'PUT' })

      await cartPage.increaseLineQuantity(page, name, 2).click()

      await expect(errorToast.updateCartLine(page)).toBeVisible()
      await expect(cartPage.lineQuantity(page, name)).toHaveValue('1')
      await expect(cartPage.heading(page, 1)).toBeVisible()
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await cartPage.increaseLineQuantity(page, name, 2).click()
      await expect(cartPage.heading(page, 2)).toBeVisible()
      await expect(cartPage.lineQuantity(page, name)).toHaveValue('2')
    }
  )
})

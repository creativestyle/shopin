/**
 * Global messages: a shopper who saves a product with the keyboard reaches
 * the message it shows with the shortcut the message names, keeps it while it
 * has focus and closes it, back on the heart they pressed. A message stays
 * while the pointer is over it and closes by itself once the pointer leaves,
 * also after an earlier one was closed with the mouse. A message shown while
 * a sheet is open waits for the sheet to close, then the keyboard reaches it.
 */

import { saveAddress } from '../support/checkout'
import { expect, freshAccountTest, test } from '../support/fixtures'
import { t } from '../support/i18n'
import {
  addressBook,
  findProducts,
  globalMessages,
  goToNewestMessage,
  layout,
  movePointerOffMessages,
  openRoute,
  outlastMessages,
  productCards,
  saveToWishlist,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const SAVED = t('wishlist.addSuccess')
const TAGS = ['@desktop', '@priority-medium', '@unverified']

test.describe('Global messages', { tag: '@accessibility' }, () => {
  test(
    'a keyboard user reaches a message with its shortcut and closes it before it disappears',
    { tag: TAGS },
    async ({ page }) => {
      await page.clock.install()
      const [product] = await findProducts(page, 1)
      await saveToWishlist(page, product.name, { withKeyboard: true })
      const message = globalMessages.message(page, SAVED)
      await expect(globalMessages.shortcutHint(page, SAVED)).toBeVisible()

      await goToNewestMessage(page)
      await expect(message).toBeFocused()
      await outlastMessages(page)
      await expect(message).toBeVisible()

      await page.keyboard.press('Tab')
      await expect(globalMessages.close(page, SAVED)).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(message).toHaveCount(0)
      await expect(
        productCards.wishlistToggle(layout.main(page), product.name)
      ).toBeFocused()
    }
  )

  test(
    'a message stays while the pointer is over it and closes by itself once the pointer leaves',
    { tag: TAGS },
    async ({ page }) => {
      await page.clock.install()
      const [product] = await findProducts(page, 1)
      await saveToWishlist(page, product.name)
      const message = globalMessages.message(page, SAVED)
      await expect(message).toBeVisible()
      await expect(globalMessages.shortcutHint(page, SAVED)).toHaveCount(0)

      await message.hover()
      await outlastMessages(page)
      await expect(message).toBeVisible()

      await movePointerOffMessages(page)
      await outlastMessages(page)
      await expect(message).toHaveCount(0)
    }
  )

  test(
    'after a message is closed with the mouse, the next one still closes by itself',
    { tag: TAGS },
    async ({ page }) => {
      await page.clock.install()
      const [first, second] = await findProducts(page, 2)
      await saveToWishlist(page, first.name)
      await globalMessages.close(page, SAVED).click()
      await expect(globalMessages.message(page, SAVED)).toHaveCount(0)

      await saveToWishlist(page, second.name)
      await expect(globalMessages.message(page, SAVED)).toBeVisible()
      await movePointerOffMessages(page)
      await outlastMessages(page)

      await expect(globalMessages.message(page, SAVED)).toHaveCount(0)
    }
  )

  freshAccountTest(
    'a message shown while a sheet is open waits for it to close, then a keyboard user reaches it',
    { tag: [...TAGS, '@sign-in'] },
    async ({ page, freshAccount }) => {
      const madeDefault = t(
        'account.myAccount.addresses.setDefaultShippingSuccess'
      )
      await page.clock.install()
      await saveAddress(page, freshAccount.email)
      await openRoute(page, ROUTES.accountAddresses)
      const edit = addressBook.edit(page, TEST_DATA.address)
      await edit.press('Enter')
      const sheet = addressBook.sheet(page, 'edit')

      await addressBook.setDefaultIn(sheet, 'Shipping').press('Enter')
      const message = globalMessages.message(page, madeDefault)
      await expect(message).toBeVisible()
      await expect(globalMessages.shortcutHint(page, madeDefault)).toBeHidden()
      await outlastMessages(page)
      await expect(message).toBeVisible()

      await page.keyboard.press('Escape')
      await expect(sheet).toBeHidden()
      await expect(globalMessages.shortcutHint(page, madeDefault)).toBeVisible()
      await goToNewestMessage(page)
      await expect(message).toBeFocused()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await expect(message).toHaveCount(0)
      await expect(edit).toBeFocused()
    }
  )
})

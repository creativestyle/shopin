/**
 * Global messages: a shopper who saves a product with the keyboard reaches
 * the message it shows with the shortcut the message names, keeps it while it
 * has focus and closes it, focus staying on the page. A message stays while
 * the pointer is over it and closes by itself once the pointer leaves.
 */

import { expect, test } from '../support/fixtures'
import { t } from '../support/i18n'
import {
  expectFocusKept,
  findProducts,
  globalMessages,
  goToNewestMessage,
  movePointerOffMessages,
  outlastMessages,
  saveToWishlist,
} from '../support/pages'

const SAVED = t('wishlist.addSuccess')

test.describe('Global messages', { tag: '@accessibility' }, () => {
  test(
    'a keyboard user reaches a message with its shortcut and closes it before it disappears',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const [product] = await findProducts(page, 1)
      await saveToWishlist(page, product.name, {
        withKeyboard: true,
        beforePress: () => page.clock.install(),
      })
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
      await expectFocusKept(page)
    }
  )

  test(
    'a message stays while the pointer is over it and closes by itself once the pointer leaves',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const [product] = await findProducts(page, 1)
      await saveToWishlist(page, product.name, {
        beforePress: () => page.clock.install(),
      })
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
})

/**
 * Wishlist changes the BFF fails, forced through the fault proxy: saving a
 * product and taking one off each say the change failed, without technical
 * detail, leave the wishlist as it was, and work once the BFF answers.
 */

import { expect, test } from '../support/fixtures'
import {
  errorToast,
  expectNoTechnicalDetail,
  expectWishlist,
  findProducts,
  layout,
  productCards,
  readWishlistNames,
  removeFromWishlist,
  saveToWishlist,
  tapWishlistHeart,
  wishlistPage,
} from '../support/pages'
import { BFF_ROUTES } from '../support/test-data'

const TAGS = ['@desktop', '@priority-medium', '@unverified']

test.describe('Wishlist the BFF fails', { tag: '@wishlist' }, () => {
  test(
    'a product that is not saved says so and leaves its heart unpressed, and is saved once the BFF answers and the shopper taps again',
    { tag: TAGS },
    async ({ page, faults }) => {
      const [{ name }] = await findProducts(page, 1)
      await faults.fail(BFF_ROUTES.wishlistItems, { method: 'POST' })

      await tapWishlistHeart(page, name)

      await expect(errorToast.addToWishlist(page)).toBeVisible()
      await expect(
        productCards.wishlistToggle(layout.main(page), name)
      ).toHaveAttribute('aria-pressed', 'false')
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await saveToWishlist(page, name)
      await readWishlistNames(page, 1)
    }
  )

  test(
    'a product that is not removed says so and stays on the wishlist, and is removed once the BFF answers and the shopper taps again',
    { tag: TAGS },
    async ({ page, faults }) => {
      const [{ name }] = await findProducts(page, 1)
      await saveToWishlist(page, name)
      const [item] = await readWishlistNames(page, 1)
      const heart = productCards.wishlistToggle(layout.main(page), item)
      await expect(heart).toHaveAttribute('aria-pressed', 'true')
      await faults.fail(BFF_ROUTES.wishlistItems, { method: 'DELETE' })

      await heart.click()

      await expect(errorToast.removeFromWishlist(page)).toBeVisible()
      await expect(wishlistPage.item(page, item)).toBeVisible()
      await expect(heart).toHaveAttribute('aria-pressed', 'true')
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await removeFromWishlist(page, item)
      await expectWishlist(page, [])
    }
  )
})

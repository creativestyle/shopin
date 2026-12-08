/**
 * Wishlist: a product a guest saves with the heart follows them into their
 * account at sign-in; there they save a second one, take the first off the
 * wishlist and add the second to the cart, where it stays on the wishlist too.
 */

import { expect, test } from '../support/fixtures'
import {
  addToCartDialog,
  addWishlistItemToCart,
  expectCartLines,
  expectWishlist,
  findProducts,
  layout,
  openRoute,
  productCards,
  readOnlyCartLine,
  readWishlistNames,
  removeFromWishlist,
  saveToWishlist,
  signInAs,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

test.describe('Wishlist', { tag: '@wishlist' }, () => {
  test(
    'guest saves a product, keeps it after signing in, saves a second, removes the first and adds the second to the cart',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page, newAccount }) => {
      const [first, second] = await findProducts(page, 2)
      await saveToWishlist(page, first.name)
      const [firstItem] = TEST_DATA.wishlistShowsProductName
        ? [first.name]
        : await readWishlistNames(page, 1)
      await expectWishlist(page, [firstItem])

      await openRoute(page, ROUTES.signIn)
      await signInAs(page, newAccount)
      await expectWishlist(page, [firstItem])

      await openRoute(page, ROUTES.category)
      await expect(
        productCards.wishlistToggle(layout.main(page), first.name)
      ).toHaveAttribute('aria-pressed', 'true')
      await saveToWishlist(page, second.name)
      const [, secondItem] = TEST_DATA.wishlistShowsProductName
        ? [first.name, second.name]
        : await readWishlistNames(page, 2)
      await expectWishlist(page, [firstItem, secondItem])

      await removeFromWishlist(page, firstItem)
      await expectWishlist(page, [secondItem])

      await addWishlistItemToCart(page, secondItem)
      const miniCart = addToCartDialog.dialog(page, 1)
      await expect(miniCart).toBeVisible()
      const line = TEST_DATA.cartLineShowsProductName
        ? secondItem
        : await readOnlyCartLine(miniCart)
      await expectCartLines(page, [line])
      await expectWishlist(page, [secondItem])
    }
  )
})

/**
 * Wishlist: a product a guest saves with the heart follows them into their
 * account at sign-in; a customer with two saved products takes one off the
 * wishlist and adds the other to the cart, where it stays on the wishlist too.
 */

import { expect, freshAccountTest, test } from '../support/fixtures'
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
    'guest saves a product and finds it on the account wishlist after signing in',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page, newAccount }) => {
      const [product] = await findProducts(page, 1)
      await saveToWishlist(page, product.name)
      const [item] = TEST_DATA.wishlistShowsProductName
        ? [product.name]
        : await readWishlistNames(page, 1)
      await expectWishlist(page, [item])

      await openRoute(page, ROUTES.signIn)
      await signInAs(page, newAccount)
      await expectWishlist(page, [item])

      await openRoute(page, ROUTES.category)
      await expect(
        productCards.wishlistToggle(layout.main(page), product.name)
      ).toHaveAttribute('aria-pressed', 'true')
    }
  )

  freshAccountTest(
    'customer saves two products, takes one off the wishlist and adds the other to the cart, keeping it saved',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const products = await findProducts(page, 2)
      for (const { name } of products) {
        await saveToWishlist(page, name)
      }
      const [removed, kept] = TEST_DATA.wishlistShowsProductName
        ? products.map(({ name }) => name)
        : await readWishlistNames(page, 2)
      await expectWishlist(page, [removed, kept])

      await removeFromWishlist(page, removed)
      await expectWishlist(page, [kept])

      await addWishlistItemToCart(page, kept)
      const miniCart = addToCartDialog.dialog(page, 1)
      await expect(miniCart).toBeVisible()
      const line = TEST_DATA.cartLineShowsProductName
        ? kept
        : await readOnlyCartLine(miniCart)
      await expectCartLines(page, [line])
      await expectWishlist(page, [kept])
    }
  )
})

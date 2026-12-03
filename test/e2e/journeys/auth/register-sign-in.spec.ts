/**
 * Register, sign in, guest cart kept: a guest's cart lines survive registering
 * and signing in and join the customer's earlier ones; signing out takes the
 * customer's lines with it and closes the account pages.
 */

import { addCartLineIn, addProductToCart } from '../support/checkout'
import { expect, signedInTest, test } from '../support/fixtures'
import {
  cartPage,
  expectCartLines,
  expectSignInRequired,
  findProductUrls,
  openRoute,
  readCartLineNames,
  registerAndConfirm,
  signInAs,
  signOut,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Register, sign in, guest cart kept', { tag: '@auth' }, () => {
  test(
    'guest registers and keeps both cart lines',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, newAccount }) => {
      for (const href of await findProductUrls(page, 2)) {
        await addProductToCart(page, href)
      }
      const names = await readCartLineNames(page, 2)

      await openRoute(page, ROUTES.signUp)
      await registerAndConfirm(page, newAccount)
      await signInAs(page, newAccount)

      await expectCartLines(page, names)
    }
  )

  test(
    'customer signs in with a guest line and keeps it beside their earlier line',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, customer, customerContext }) => {
      const [earlierHref, guestHref] = await findProductUrls(page, 2)
      const earlier = await addCartLineIn(customerContext, earlierHref)

      await addProductToCart(page, guestHref)
      const [guest] = await readCartLineNames(page, 1)

      await openRoute(page, ROUTES.signIn)
      await signInAs(page, customer)
      await expectCartLines(page, [guest, earlier])
    }
  )

  test(
    'signing out leaves no customer lines in the cart',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, customer, customerContext }) => {
      const [href] = await findProductUrls(page, 1)
      const customerLine = await addCartLineIn(customerContext, href)

      await openRoute(page, ROUTES.signIn)
      await signInAs(page, customer)
      await expectCartLines(page, [customerLine])

      await signOut(page)
      await openRoute(page, ROUTES.cart)
      await expect(cartPage.emptyMessage(page)).toBeVisible()
      await expect(cartPage.lines(page)).toHaveCount(0)
    }
  )

  signedInTest(
    'after sign-out the account and orders lead to sign-in without customer data',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, account }) => {
      await signOut(page)

      await expectSignInRequired(page, ROUTES.account, account)
      await expectSignInRequired(page, ROUTES.accountOrders, account)
    }
  )
})

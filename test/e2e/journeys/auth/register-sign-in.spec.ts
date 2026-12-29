/**
 * Register, sign in, guest cart kept: a guest's cart lines survive registering,
 * stay in the guest's cart until sign-in, and are in the account at its first
 * sign-in, on the same device or another one; they join the customer's earlier
 * ones, a line both carts hold counted once; signing out takes the
 * customer's lines with it and closes the account pages. The sign-up
 * confirmation is titled by its one level-1 heading, which takes the focus on
 * arrival.
 */

import { addCartLineIn, addProductToCart } from '../support/checkout'
import { expect, signedInTest, test } from '../support/fixtures'
import {
  authSubpages,
  cartPage,
  expectCartLines,
  expectOnlyPageHeadingFocused,
  expectSignInRequired,
  findProductUrls,
  openRoute,
  readCartLineNames,
  register,
  registerAndConfirm,
  signInAs,
  signOut,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe(
  'Register, sign in, guest cart kept',
  { tag: ['@auth', '@sign-in'] },
  () => {
    test(
      'guest registers and keeps both cart lines, before signing in and after',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, signUpAccount }) => {
        for (const href of await findProductUrls(page, 2)) {
          await addProductToCart(page, href)
        }
        const names = await readCartLineNames(page, 2)

        await openRoute(page, ROUTES.signUp)
        await registerAndConfirm(page, signUpAccount)
        await expectCartLines(page, names)

        await openRoute(page, ROUTES.signIn)
        await signInAs(page, signUpAccount)

        await expectCartLines(page, names)
      }
    )

    test(
      'guest registers and finds both cart lines at the first sign-in on another device',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, signUpAccount, otherDeviceContext }) => {
        for (const href of await findProductUrls(page, 2)) {
          await addProductToCart(page, href)
        }
        const names = await readCartLineNames(page, 2)

        await openRoute(page, ROUTES.signUp)
        await registerAndConfirm(page, signUpAccount)
        const otherDevice = await otherDeviceContext.newPage()
        await openRoute(otherDevice, ROUTES.signIn)
        await signInAs(otherDevice, signUpAccount)

        await expectCartLines(otherDevice, names)
      }
    )

    test(
      'the sign-up confirmation has its title as its one level-1 heading, focused on arrival',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, signUpAccount }) => {
        await openRoute(page, ROUTES.signUp)
        await register(page, signUpAccount)

        await expectOnlyPageHeadingFocused(
          page,
          authSubpages.registrationSuccess(page)
        )
      }
    )

    test(
      'customer signs in with a guest line and keeps it beside their earlier line, a line both hold counted once',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, newAccount, newAccountContext }) => {
        const [earlierHref, guestHref] = await findProductUrls(page, 2)
        const earlier = await addCartLineIn(newAccountContext, earlierHref)

        await addProductToCart(page, guestHref)
        const [guest] = await readCartLineNames(page, 1)
        await addProductToCart(page, earlierHref)

        await openRoute(page, ROUTES.signIn)
        await signInAs(page, newAccount)
        await expectCartLines(page, [guest, earlier])
      }
    )

    test(
      'signing out leaves no customer lines in the cart',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, newAccount, newAccountContext }) => {
        const [href] = await findProductUrls(page, 1)
        const customerLine = await addCartLineIn(newAccountContext, href)

        await openRoute(page, ROUTES.signIn)
        await signInAs(page, newAccount)
        await expectCartLines(page, [customerLine])

        await signOut(page)
        await openRoute(page, ROUTES.cart)
        await expect(cartPage.emptyMessage(page)).toBeVisible()
        await expect(cartPage.lines(page)).toHaveCount(0)
      }
    )

    signedInTest(
      'after sign-out the account and orders lead to sign-in without customer data',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, account }) => {
        await signOut(page)

        await expectSignInRequired(page, ROUTES.account, account)
        await expectSignInRequired(page, ROUTES.accountOrders, account)
      }
    )
  }
)

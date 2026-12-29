/**
 * Where a shopper finds sign-in: the header's account link, on the phone and
 * on desktop, and the empty cart. A shop without sign-in offers neither.
 */

import { expect, signedInTest, test } from '../support/fixtures'
import {
  accountPages,
  atPath,
  authPages,
  cartPage,
  expectEmptyCartOffersNoSignIn,
  layout,
  openRoute,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Sign-in entry points', { tag: '@auth' }, () => {
  test(
    "a guest reaches sign-in through the header's account link",
    {
      tag: ['@desktop', '@mobile', '@priority-high', '@sign-in', '@unverified'],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)

      await layout.accountLink(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.signIn))
      await expect(authPages.signInButton(page)).toBeVisible()
    }
  )

  signedInTest(
    "a signed-in customer reaches the account through the header's account link",
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)

      await layout.accountLink(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.account))
      await expect(accountPages.overviewHeading(page)).toBeVisible()
    }
  )

  test(
    'a guest reaches sign-in from the empty cart',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.cart)
      await expect(cartPage.emptyMessage(page)).toBeVisible()

      await cartPage.signIn(page).click()

      await expect(page).toHaveURL(atPath(ROUTES.signIn))
      await expect(authPages.signInButton(page)).toBeVisible()
    }
  )

  test(
    'a shop without sign-in has no account link in the header',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@no-sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await expect(layout.cartLink(page)).toBeVisible()

      await expect(layout.accountLink(page)).toHaveCount(0)
    }
  )

  test(
    'the empty cart of a shop without sign-in offers no sign-in',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@no-sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.cart)

      await expect(cartPage.emptyMessage(page)).toBeVisible()
      await expectEmptyCartOffersNoSignIn(page)
    }
  )
})

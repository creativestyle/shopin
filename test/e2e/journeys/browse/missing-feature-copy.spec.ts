/**
 * No copy for features the shop does not have: no loyalty bonus or reserve in store on the product page, no
 * store locator or loyalty club link in the phone menu, no points at sign-in and no loyalty club in the sign-up terms.
 */

import { expect, test } from '../support/fixtures'
import {
  authPages,
  layout,
  mainNavigation,
  openPhoneMenu,
  openRoute,
  productPage,
} from '../support/pages'
import { MISSING_FEATURE_COPY, ROUTES } from '../support/test-data'

test.describe('Missing feature copy', { tag: '@browse' }, () => {
  test(
    'the product page shows no loyalty bonus or reserve in store',
    { tag: ['@desktop', '@mobile', '@priority-low', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.discountedProduct)
      await expect(productPage.addToBasket(page)).toBeVisible()

      await expect(productPage.buyBox(page)).not.toContainText(
        MISSING_FEATURE_COPY.buyBox
      )
    }
  )

  test(
    'the phone menu links to no store locator or loyalty club',
    { tag: ['@mobile', '@priority-low', '@unverified'] },
    async ({ page, isMobile }) => {
      test.skip(!isMobile, 'the menu with these links is the phone menu')
      await openRoute(page, ROUTES.home)
      await openPhoneMenu(page)

      await expect(
        mainNavigation.links(page, MISSING_FEATURE_COPY.menuLink)
      ).toHaveCount(0)
    }
  )

  test(
    'the sign-in page promises no points',
    {
      tag: ['@desktop', '@mobile', '@priority-low', '@sign-in', '@unverified'],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.signIn)
      await expect(authPages.signInButton(page)).toBeVisible()

      await expect(layout.main(page)).not.toContainText(
        MISSING_FEATURE_COPY.signIn
      )
    }
  )

  test(
    'the sign-up terms name no loyalty club',
    {
      tag: ['@desktop', '@mobile', '@priority-low', '@sign-in', '@unverified'],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.signUp)
      await expect(authPages.acceptTerms(page)).toBeVisible()

      await expect(authPages.acceptTerms(page)).not.toHaveAccessibleName(
        MISSING_FEATURE_COPY.signUpTerms
      )
    }
  )
})

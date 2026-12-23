/**
 * Social sign-in: sign-in and sign-up offer the social providers the shop's
 * sign-in declares, and none when it declares none. Through the mock's test
 * provider, an e-mail address the provider verified signs in to the account
 * that has it, an unverified one nobody has gets a new account, and an
 * unverified one an account has is refused; the guest's cart line is kept
 * every time.
 */

import { bffApi, readSocialProviderNames } from '../support/bff-api'
import { addCartLineIn, addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  accountPages,
  atPath,
  consentWithTestProvider,
  expectCartLines,
  expectSignInRequired,
  expectSocialProviders,
  findProductUrls,
  openRoute,
  readCartLineNames,
  socialSignIn,
} from '../support/pages'
import { NEW_CUSTOMER_NAME, ROUTES, uniqueEmail } from '../support/test-data'

test.describe('Social sign-in', { tag: ['@auth', '@sign-in'] }, () => {
  test(
    'sign-in and sign-up offer a button for each social provider the sign-in declares, and none when it declares none',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const providers = await readSocialProviderNames(bffApi(page.request))

      for (const route of [ROUTES.signIn, ROUTES.signUp]) {
        await openRoute(page, route)
        await expectSocialProviders(page, providers)
      }
    }
  )

  test(
    "a guest signs in with an e-mail address the provider verified to the account that has it, the guest's line beside the account's",
    { tag: ['@desktop', '@priority-high', '@mock-only', '@unverified'] },
    async ({ page, newAccount, newAccountContext }) => {
      const [earlierHref, guestHref] = await findProductUrls(page, 2)
      const earlier = await addCartLineIn(newAccountContext, earlierHref)
      await addProductToCart(page, guestHref)
      const [guest] = await readCartLineNames(page, 1)

      await openRoute(page, ROUTES.signIn)
      await consentWithTestProvider(page, {
        email: newAccount.email,
        emailVerified: true,
      })

      await expect(page).toHaveURL(atPath(ROUTES.account))
      await expect(
        accountPages.overviewHeading(
          page,
          `${newAccount.firstName} ${newAccount.lastName}`
        )
      ).toBeVisible()
      await expectCartLines(page, [guest, earlier])
    }
  )

  test(
    "a guest signs up with an unverified e-mail address no account has and gets a new account, with the guest's line",
    { tag: ['@desktop', '@priority-high', '@mock-only', '@unverified'] },
    async ({ page }) => {
      const [href] = await findProductUrls(page, 1)
      await addProductToCart(page, href)
      const [guest] = await readCartLineNames(page, 1)

      await openRoute(page, ROUTES.signUp)
      await consentWithTestProvider(page, {
        email: uniqueEmail('social'),
        emailVerified: false,
        name: NEW_CUSTOMER_NAME,
      })

      await expect(page).toHaveURL(atPath(ROUTES.account))
      await expect(
        accountPages.overviewHeading(
          page,
          `${NEW_CUSTOMER_NAME.firstName} ${NEW_CUSTOMER_NAME.lastName}`
        )
      ).toBeVisible()
      await expectCartLines(page, [guest])
    }
  )

  test(
    'an unverified e-mail address an account has is refused with the reason, and the guest keeps the line',
    { tag: ['@desktop', '@priority-high', '@mock-only', '@unverified'] },
    async ({ page, newAccount }) => {
      const [href] = await findProductUrls(page, 1)
      await addProductToCart(page, href)
      const [guest] = await readCartLineNames(page, 1)

      await openRoute(page, ROUTES.signIn)
      await consentWithTestProvider(page, {
        email: newAccount.email,
        emailVerified: false,
      })

      await expect(socialSignIn.accountExists(page)).toBeVisible()
      await expect(socialSignIn.backToSignIn(page)).toBeVisible()
      await expectCartLines(page, [guest])
      await expectSignInRequired(page, ROUTES.account, newAccount)
    }
  )
})

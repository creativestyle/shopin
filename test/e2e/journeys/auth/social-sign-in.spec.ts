/**
 * Social sign-in: sign-in and sign-up offer the social providers the shop's
 * sign-in declares, and none when it declares none. Through the mock's test
 * provider, an e-mail address the provider verified signs in to the account
 * that has it, an unverified one nobody has gets a new account, and an
 * unverified one an account has is refused; the guest's cart line is kept
 * every time. The new account never shows the unverified address or the
 * stand-in it got, and orders with the address typed at checkout. Checkout's
 * sign-in step offers the providers too and comes back to checkout.
 */

import { bffApi, readSocialProviderNames } from '../support/bff-api'
import {
  addCartLineIn,
  addProductToCart,
  openCheckoutFromCart,
  shipToBillingAddressAndReview,
} from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  accountPages,
  addressForm,
  atPath,
  checkoutPages,
  consentWithTestProvider,
  contactData,
  expectCartLines,
  expectNoStandInAddress,
  expectOrderConfirmation,
  expectSignInRequired,
  expectSocialProviders,
  findProductUrls,
  fillAddressForm,
  openRoute,
  payOnDemoPaymentPage,
  placeOrder,
  readCartLineNames,
  readOneLineSummary,
  socialSignIn,
} from '../support/pages'
import {
  NEW_CUSTOMER_NAME,
  PAYMENT_METHOD,
  ROUTES,
  uniqueEmail,
} from '../support/test-data'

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
      // The unverified address is not the account's, nor is the stand-in it got
      await expectNoStandInAddress(page)
      await openRoute(page, ROUTES.accountMyData)
      await expect(contactData.edit(page)).toBeVisible()
      await expectNoStandInAddress(page)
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

  test(
    "a guest continues with a provider from checkout's sign-in step and comes back to checkout with the cart",
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@mock-only',
        '@unverified',
      ],
    },
    async ({ page, newAccount }) => {
      await addProductToCart(page)
      await openCheckoutFromCart(page)
      await expect(page).toHaveURL(atPath(ROUTES.checkout))

      await consentWithTestProvider(page, {
        email: newAccount.email,
        emailVerified: true,
      })

      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))
      await expect(checkoutPages.orderSummaryItems(page)).toHaveCount(1)
    }
  )

  test(
    'a customer whose address the provider did not verify types one at checkout and orders with it, shown no stand-in address',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@mock-only',
        '@mock-psp',
        '@places-order',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await addProductToCart(page)
      await openCheckoutFromCart(page)
      await consentWithTestProvider(page, {
        email: uniqueEmail('social-unverified'),
        emailVerified: false,
        name: NEW_CUSTOMER_NAME,
      })
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))
      const billing = checkoutPages.activeStep(page, 'billing')
      await expect(addressForm.field(billing, 'email')).toHaveValue('')
      await expectNoStandInAddress(page)

      const email = uniqueEmail('typed-at-checkout')
      await fillAddressForm(billing, email)
      await checkoutPages.continueTo(page, 'billing', 'shipping').click()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('shipping')))
      await shipToBillingAddressAndReview(page, PAYMENT_METHOD)
      await expectNoStandInAddress(page)
      const { itemName, total } = await readOneLineSummary(page)
      await placeOrder(page)
      await payOnDemoPaymentPage(page)

      await expectOrderConfirmation(page, {
        email,
        itemName,
        total,
        paymentMethod: PAYMENT_METHOD,
      })
      await expectNoStandInAddress(page)
    }
  )
})

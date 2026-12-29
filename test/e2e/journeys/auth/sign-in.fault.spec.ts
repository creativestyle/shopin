/**
 * Sign-in, sign-up, the password pages and sign-out on a page opened before the
 * shop dropped sign-in: the BFF no longer has the route and answers 404. The
 * shopper reads that the shop has no customer accounts, without technical
 * detail, and no page claims the step worked.
 */

import { expect, signedInTest, test } from '../support/fixtures'
import {
  accountPages,
  atPath,
  authPages,
  expectNoTechnicalDetail,
  openRoute,
  sendForgotPasswordForm,
  sendResetPasswordForm,
  sendSignInForm,
  sendSignUpForm,
} from '../support/pages'
import {
  BFF_ROUTES,
  PLACEHOLDER_IDS,
  ROUTES,
  newPassword,
  uniqueEmail,
} from '../support/test-data'

const TAGS = ['@desktop', '@priority-medium', '@sign-in', '@unverified']
const NOT_FOUND = { method: 'POST', status: 404 }

test.describe('Sign-in the BFF does not serve', { tag: '@auth' }, () => {
  test(
    'sign-in answering 404 says customer accounts are not available, without technical detail',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.signIn, NOT_FOUND)
      await openRoute(page, ROUTES.signIn)

      await sendSignInForm(page, {
        email: uniqueEmail('accounts-unavailable'),
        password: newPassword(),
      })

      await expect(authPages.accountsUnavailable(page, 'signIn')).toBeVisible()
      await expectNoTechnicalDetail(page, 404)
    }
  )

  test(
    'sign-up answering 404 says customer accounts are not available, without technical detail',
    { tag: TAGS },
    async ({ page, faults, signUpAccount }) => {
      await faults.fail(BFF_ROUTES.signUp, NOT_FOUND)
      await openRoute(page, ROUTES.signUp)

      await sendSignUpForm(page, signUpAccount)

      await expect(authPages.accountsUnavailable(page, 'signUp')).toBeVisible()
      await expectNoTechnicalDetail(page, 404)
    }
  )

  test(
    'an e-mail confirmation answering 404 says customer accounts are not available, without technical detail',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.confirmEmail, NOT_FOUND)

      await openRoute(page, ROUTES.verifyEmailLink(PLACEHOLDER_IDS.token))

      await expect(
        authPages.accountsUnavailable(page, 'registrationSuccess')
      ).toBeVisible()
      await expectNoTechnicalDetail(page, 404)
    }
  )

  test(
    'a password reset request answering 404 says customer accounts are not available, not that a link is on its way',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.forgotPassword, NOT_FOUND)

      await sendForgotPasswordForm(page, uniqueEmail('accounts-unavailable'))

      await expect(
        authPages.accountsUnavailable(page, 'forgotPassword')
      ).toBeVisible()
      await expect(page).toHaveURL(atPath(ROUTES.forgotPassword))
      await expectNoTechnicalDetail(page, 404)
    }
  )

  test(
    'a new password answering 404 says customer accounts are not available, without technical detail',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.resetPassword, NOT_FOUND)

      await sendResetPasswordForm(page, PLACEHOLDER_IDS.token, newPassword())

      await expect(
        authPages.accountsUnavailable(page, 'resetPassword')
      ).toBeVisible()
      await expectNoTechnicalDetail(page, 404)
    }
  )

  signedInTest(
    'sign-out answering 404 says customer accounts are not available, without technical detail',
    { tag: TAGS },
    async ({ page, faults }) => {
      await faults.fail(BFF_ROUTES.signOut, NOT_FOUND)
      await openRoute(page, ROUTES.account)

      await accountPages.logout(page).click()

      await expect(accountPages.accountsUnavailable(page)).toBeVisible()
      await expectNoTechnicalDetail(page, 404)
    }
  )
})

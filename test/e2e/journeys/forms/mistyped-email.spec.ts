/**
 * Mistyped e-mail address: a form sent with an address it does not accept
 * says so under the field, with an example of the expected format, and
 * sends nothing.
 */

import { prepareCheckout } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  addressForm,
  atPath,
  authPages,
  checkoutPages,
  expectEmailFormatError,
  openRoute,
  sendsNoBffRequest,
} from '../support/pages'
import { INVALID_EMAIL, ROUTES, newPassword } from '../support/test-data'

test.describe('Mistyped e-mail address', () => {
  test(
    'sign-in shows the expected format and signs nobody in',
    {
      tag: [
        '@auth',
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await openRoute(page, ROUTES.signIn)
      const email = authPages.field(page, 'account.signIn.emailLabel')
      await email.fill(INVALID_EMAIL)
      await authPages
        .field(page, 'account.signIn.passwordLabel')
        .fill(newPassword())

      await sendsNoBffRequest(page, 'POST', '/auth/login', () =>
        authPages.signInButton(page).click()
      )

      await expectEmailFormatError(email)
      await expect(email).toBeFocused()
    }
  )

  test(
    'the billing step shows the expected format and sends no address',
    {
      tag: [
        '@checkout',
        '@desktop',
        '@mobile',
        '@priority-medium',
        '@unverified',
      ],
    },
    async ({ page }) => {
      await prepareCheckout(page)
      await openRoute(page, ROUTES.checkoutStep('billing'))
      const email = addressForm.field(
        checkoutPages.activeStep(page, 'billing'),
        'email'
      )
      await email.fill(INVALID_EMAIL)

      // Enter never leaves the field: only the submit can show the message, and the browser's own check would stop it
      await sendsNoBffRequest(page, 'PUT', '/cart/billing-address', () =>
        email.press('Enter')
      )

      await expectEmailFormatError(email)
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))
    }
  )
})

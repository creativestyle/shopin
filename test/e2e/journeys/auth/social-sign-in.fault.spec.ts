/**
 * A social sign-in whose completion the BFF did not answer: the return page
 * says so, and reloading it completes the sign-in and still goes where it
 * started, back to checkout.
 */

import { addProductToCart, openCheckoutFromCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import { atPath, consentWithTestProvider, socialSignIn } from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

test.describe(
  'Social sign-in the BFF fails',
  { tag: ['@auth', '@sign-in'] },
  () => {
    test(
      'a social sign-in from checkout whose completion failed finishes on a reload, back at checkout',
      { tag: ['@desktop', '@priority-medium', '@mock-only', '@unverified'] },
      async ({ page, faults, newAccount }) => {
        await addProductToCart(page)
        await openCheckoutFromCart(page)
        await faults.fail(BFF_ROUTES.socialSignInComplete, {
          method: 'POST',
          status: 503,
          times: 1,
        })

        await consentWithTestProvider(page, {
          email: newAccount.email,
          emailVerified: true,
        })
        await expect(socialSignIn.failed(page)).toBeVisible()
        await page.reload()

        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))
      }
    )
  }
)

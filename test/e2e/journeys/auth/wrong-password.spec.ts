/**
 * Wrong password: a guest with a cart who mistypes the password reads that
 * the e-mail or password is wrong, from an alert region the form held before
 * so a screen reader announces it, keeps focus in the form to correct the
 * entry, and keeps the guest cart.
 */

import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  announcesInMountedRegion,
  atPath,
  authPages,
  expectCartLines,
  findProductUrls,
  openRoute,
  readCartLineNames,
} from '../support/pages'
import { ROUTES, newPassword } from '../support/test-data'

test.describe('Wrong password', { tag: ['@auth', '@sign-in'] }, () => {
  test(
    'with a guest cart, a wrong password is announced from the form’s alert region, focus stays on sign-in and the cart is kept',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page, newAccount }) => {
      const [href] = await findProductUrls(page, 1)
      await addProductToCart(page, href)
      const names = await readCartLineNames(page, 1)
      await openRoute(page, ROUTES.signIn)
      await authPages
        .field(page, 'account.signIn.emailLabel')
        .fill(newAccount.email)
      await authPages
        .field(page, 'account.signIn.passwordLabel')
        .fill(newPassword())

      await announcesInMountedRegion(
        page,
        authPages.invalidCredentials(page),
        () => authPages.signInButton(page).click()
      )

      await expect(authPages.signInButton(page)).toBeFocused()
      await expect(page).toHaveURL(atPath(ROUTES.signIn))
      await expectCartLines(page, names)
    }
  )
})

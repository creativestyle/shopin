/**
 * The account on the phone, where the overview is the way between its pages:
 * a customer signs in from the header's account link, opens My Data from the
 * overview, goes back by the back link only the phone shows, and signs out
 * from the overview.
 */

import { expect, test } from '../support/fixtures'
import {
  atPath,
  backToAccountOverview,
  expectMyDataSection,
  expectSignInRequired,
  layout,
  openMyDataFromOverview,
  openRoute,
  signInAs,
  signOutFromOverview,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Account on the phone', { tag: ['@account', '@sign-in'] }, () => {
  test(
    "customer signs in from the header's account link, opens My Data, goes back to the overview and signs out there",
    { tag: ['@mobile', '@priority-high', '@unverified'] },
    async ({ page, newAccount }) => {
      await openRoute(page, ROUTES.home)
      await layout.accountLink(page).click()
      await expect(page).toHaveURL(atPath(ROUTES.signIn))
      await signInAs(page, newAccount)

      await openMyDataFromOverview(page)
      await expectMyDataSection(page, 'personalDataLabel')
      await backToAccountOverview(page)

      await signOutFromOverview(page)
      await expectSignInRequired(page, ROUTES.account, newAccount)
    }
  )
})

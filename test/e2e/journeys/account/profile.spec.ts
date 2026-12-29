/**
 * Account: profile, addresses, password. A customer renames themselves, keeps
 * an address book, changes the password, and resets a forgotten one through
 * the reset link; each change is checked where it shows next, not only in the
 * form that made it. The reset request's confirmation is titled by its one
 * level-1 heading, which takes the focus on arrival.
 */

import { saveAddress } from '../support/checkout'
import {
  expect,
  freshAccountTest,
  signedInTest,
  test,
} from '../support/fixtures'
import {
  addressBook,
  addSavedAddress,
  authSubpages,
  changeName,
  changePassword,
  contactData,
  deleteSavedAddress,
  editSavedAddress,
  expectDefaultAddress,
  expectMyDataSection,
  expectName,
  expectOnlyPageHeadingFocused,
  expectResetLinkMessage,
  expectSignInRequired,
  makeDefaultAddress,
  openMyDataSection,
  openRoute,
  requestPasswordReset,
  resetPasswordThroughLink,
  signInAs,
} from '../support/pages'
import {
  EDITED_ADDRESS,
  NEW_CUSTOMER_NAME,
  newPassword,
  ROUTES,
  TEST_DATA,
  uniqueEmail,
} from '../support/test-data'

test.describe(
  'Account: profile, addresses, password',
  { tag: ['@account', '@sign-in'] },
  () => {
    freshAccountTest(
      'customer changes the name and sees it after a reload',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, ROUTES.accountMyData)
        await changeName(page, NEW_CUSTOMER_NAME)

        await page.reload()
        await expectName(page, NEW_CUSTOMER_NAME)
      }
    )

    signedInTest(
      'customer moves between My Data sections, each marked as the current page and headed by one h2 under the h1',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, ROUTES.accountMyData)
        await expectMyDataSection(page, 'personalDataLabel')

        await openMyDataSection(page, 'addressesLabel')
        await expectMyDataSection(page, 'addressesLabel')

        await openMyDataSection(page, 'changePasswordLabel')
        await expectMyDataSection(page, 'changePasswordLabel')

        await openMyDataSection(page, 'personalDataLabel')
        await expectMyDataSection(page, 'personalDataLabel')
      }
    )

    signedInTest(
      'closing the contact data sheet with Escape puts focus back on its edit button',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, ROUTES.accountMyData)
        await contactData.edit(page).click()
        await expect(contactData.sheet(page)).toBeVisible()

        await page.keyboard.press('Escape')
        await expect(contactData.sheet(page)).toBeHidden()
        await expect(contactData.edit(page)).toBeFocused()
      }
    )

    signedInTest(
      'closing the contact data sheet with its close button puts focus back on its edit button',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, ROUTES.accountMyData)
        await contactData.edit(page).click()

        await contactData.close(page).click()
        await expect(contactData.sheet(page)).toBeHidden()
        await expect(contactData.edit(page)).toBeFocused()
      }
    )

    freshAccountTest(
      'saving the contact data sheet puts focus back on its edit button',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await openRoute(page, ROUTES.accountMyData)
        await changeName(page, NEW_CUSTOMER_NAME)

        await expect(contactData.edit(page)).toBeFocused()
      }
    )

    freshAccountTest(
      'customer adds an address and finds it after a reload',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        await openRoute(page, ROUTES.accountAddresses)
        await expect(addressBook.noAddresses(page)).toBeVisible()
        await addSavedAddress(page, freshAccount.email)

        await openRoute(page, ROUTES.accountAddresses)
        await expect(addressBook.cards(page)).toHaveCount(1)
        await expect(addressBook.card(page, TEST_DATA.address)).toBeVisible()
      }
    )

    freshAccountTest(
      'customer edits a saved address and finds the change after a reload',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        await saveAddress(page, freshAccount.email)
        await openRoute(page, ROUTES.accountAddresses)
        await editSavedAddress(page, TEST_DATA.address, EDITED_ADDRESS)

        await openRoute(page, ROUTES.accountAddresses)
        await expect(addressBook.cards(page)).toHaveCount(1)
        await expect(addressBook.card(page, EDITED_ADDRESS)).toBeVisible()
      }
    )

    freshAccountTest(
      'customer makes a saved address the default shipping and billing address',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        await saveAddress(page, freshAccount.email)
        await openRoute(page, ROUTES.accountAddresses)
        await makeDefaultAddress(page, TEST_DATA.address)

        await openRoute(page, ROUTES.accountAddresses)
        await expectDefaultAddress(page, TEST_DATA.address)
      }
    )

    freshAccountTest(
      'customer deletes a saved address and it stays gone after a reload',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        await saveAddress(page, freshAccount.email)
        await openRoute(page, ROUTES.accountAddresses)
        await deleteSavedAddress(page, TEST_DATA.address)

        await openRoute(page, ROUTES.accountAddresses)
        await expect(addressBook.noAddresses(page)).toBeVisible()
        await expect(addressBook.cards(page)).toHaveCount(0)
      }
    )

    freshAccountTest(
      'customer cancels deleting an address by keyboard: focus stays in the confirmation, then returns to its delete button',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        const address = TEST_DATA.address
        await saveAddress(page, freshAccount.email)
        await openRoute(page, ROUTES.accountAddresses)

        await addressBook.delete(page, address).focus()
        await page.keyboard.press('Enter')
        await expect(addressBook.removal(page, address)).toBeVisible()
        await expect(addressBook.cancelDelete(page, address)).toBeFocused()
        await expect(
          addressBook.add(page),
          'the page behind the confirmation is hidden from assistive technology'
        ).toHaveCount(0)

        await page.keyboard.press('Tab')
        await expect(addressBook.confirmDelete(page, address)).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(addressBook.cancelDelete(page, address)).toBeFocused()
        await page.keyboard.press('Shift+Tab')
        await expect(addressBook.confirmDelete(page, address)).toBeFocused()

        await page.keyboard.press('Escape')
        await expect(addressBook.removal(page, address)).toBeHidden()
        await expect(addressBook.delete(page, address)).toBeFocused()
        await expect(addressBook.card(page, address)).toBeVisible()
      }
    )

    freshAccountTest(
      'customer deletes an address by keyboard and focus moves to the next address',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        await saveAddress(page, freshAccount.email)
        await saveAddress(page, freshAccount.email, { address: EDITED_ADDRESS })
        await openRoute(page, ROUTES.accountAddresses)
        await expect(addressBook.cards(page)).toHaveCount(2)

        await addressBook.delete(page, TEST_DATA.address).focus()
        await page.keyboard.press('Enter')
        await expect(
          addressBook.cancelDelete(page, TEST_DATA.address)
        ).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(
          addressBook.confirmDelete(page, TEST_DATA.address)
        ).toBeFocused()
        await page.keyboard.press('Enter')

        await expect(addressBook.card(page, TEST_DATA.address)).toHaveCount(0)
        await expect(addressBook.removal(page, TEST_DATA.address)).toBeHidden()
        await expect(addressBook.delete(page, EDITED_ADDRESS)).toBeFocused()
      }
    )

    freshAccountTest(
      'customer closes the address edit sheet with Escape and focus returns to its edit button',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, freshAccount }) => {
        const address = TEST_DATA.address
        await saveAddress(page, freshAccount.email)
        await openRoute(page, ROUTES.accountAddresses)

        await addressBook.edit(page, address).focus()
        await page.keyboard.press('Enter')
        await expect(addressBook.sheet(page, 'edit')).toBeVisible()
        await page.keyboard.press('Escape')

        await expect(addressBook.sheet(page, 'edit')).toBeHidden()
        await expect(addressBook.edit(page, address)).toBeFocused()
      }
    )

    freshAccountTest(
      'customer changes the password and signs in with the new one',
      { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
      async ({ page, freshAccount }) => {
        const password = newPassword()

        await openRoute(page, ROUTES.accountChangePassword)
        await changePassword(page, freshAccount.password, password)

        await expectSignInRequired(page, ROUTES.account, freshAccount)
        await signInAs(page, { ...freshAccount, password })
      }
    )

    test(
      'a password reset request reads the same for a known and an unknown e-mail',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page, newAccount }) => {
        await requestPasswordReset(page, newAccount.email)
        await expectResetLinkMessage(page)

        await requestPasswordReset(page, uniqueEmail('unknown'))
        await expectResetLinkMessage(page)
      }
    )

    test(
      'the password reset confirmation has its title as its one level-1 heading, focused on arrival',
      { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
      async ({ page }) => {
        await requestPasswordReset(page, uniqueEmail('unknown'))

        await expectOnlyPageHeadingFocused(
          page,
          authSubpages.forgotPasswordSuccess(page)
        )
      }
    )

    test(
      'shopper sets a new password through the reset link and signs in with it',
      {
        tag: [
          '@desktop',
          '@mobile',
          '@priority-high',
          '@mock-only',
          '@unverified',
        ],
      },
      async ({ page, mockInbox, newAccount }) => {
        const password = newPassword()

        await requestPasswordReset(page, newAccount.email)
        const token = await mockInbox.passwordResetToken(newAccount.email)
        await resetPasswordThroughLink(page, token, password)

        // The reset must not sign the shopper in
        await expectSignInRequired(page, ROUTES.account, newAccount)
        await signInAs(page, { ...newAccount, password })
      }
    )
  }
)

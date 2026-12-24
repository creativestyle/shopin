/**
 * Footer: until the newsletter sign-up form exists, the newsletter block's
 * button opens a dialog saying sign-up isn't online yet; it opens by click and
 * by keyboard, keeps focus, and gives it back to the button when it closes.
 */

import { bffApi, readNewsletterSignUpLabel } from '../support/bff-api'
import { expect, test } from '../support/fixtures'
import { t } from '../support/i18n'
import { footerBlocks, openNewsletterDialog, openRoute } from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Footer', { tag: '@footer' }, () => {
  test(
    'the newsletter sign-up opens its dialog by click, and the Close button closes it and gives focus back',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const label = await readNewsletterSignUpLabel(
        bffApi(page.context().request)
      )
      test.skip(!label, 'the CMS footer has no newsletter sign-up button')
      await openRoute(page, ROUTES.home)
      const signUp = footerBlocks.newsletterSignUp(page, label!)
      await expect(signUp).toHaveAttribute('aria-haspopup', 'dialog')

      await openNewsletterDialog(page, label!, 'click')

      await expect(footerBlocks.newsletterDialog(page)).toContainText(
        t('footer.newsletterDialog.text')
      )
      await expect(footerBlocks.newsletterDialogClose(page)).toBeFocused()
      await footerBlocks.newsletterDialogClose(page).click()
      await expect(footerBlocks.newsletterDialog(page)).toBeHidden()
      await expect(signUp).toBeFocused()
    }
  )

  test(
    'the newsletter sign-up opens its dialog by keyboard, keeps focus in it, and Escape closes it and gives focus back',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const label = await readNewsletterSignUpLabel(
        bffApi(page.context().request)
      )
      test.skip(!label, 'the CMS footer has no newsletter sign-up button')
      await openRoute(page, ROUTES.home)

      await openNewsletterDialog(page, label!, 'keyboard')

      await expect(footerBlocks.newsletterDialogClose(page)).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(footerBlocks.newsletterDialogClose(page)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(footerBlocks.newsletterDialog(page)).toBeHidden()
      await expect(footerBlocks.newsletterSignUp(page, label!)).toBeFocused()
    }
  )
})

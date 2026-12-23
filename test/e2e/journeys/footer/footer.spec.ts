/**
 * Footer: the newsletter block's sign-up is a link to the page the CMS names,
 * opened in the storefront's language.
 */

import { bffApi, readNewsletterSignUp } from '../support/bff-api'
import { expect, test } from '../support/fixtures'
import { localePath } from '../support/i18n'
import {
  atPath,
  footerBlocks,
  layout,
  notFoundPage,
  openRoute,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

test.describe('Footer', { tag: '@footer' }, () => {
  test(
    'the newsletter sign-up opens the page the CMS links it to, in the storefront language',
    { tag: ['@desktop', '@mobile', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      const signUp = await readNewsletterSignUp(bffApi(page.context().request))
      test.skip(
        !signUp,
        'the CMS footer links no newsletter sign-up to a page of the shop'
      )

      await openRoute(page, ROUTES.home)
      await footerBlocks.newsletterSignUp(page, signUp!.name).click()

      await expect(page).toHaveURL(atPath(localePath(signUp!.path)))
      await expect(layout.pageHeadings(page)).not.toHaveCount(0)
      await expect(notFoundPage.heading(page)).toBeHidden()
    }
  )
})

/**
 * Consent: the shopper answers the banner and changes the choice later in the footer's cookie preferences. The
 * demo's tracking tags stand in for real ones, so what runs is checked with the demo on only.
 */

import { STOREFRONT_URL } from '../../config'
import { expectNoAccessibilityViolations } from '../support/a11y'
import { firstVisitStorageState } from '../support/cookies'
import { expect, test } from '../support/fixtures'
import {
  acceptCategory,
  consentBanner,
  cookiePreferences,
  expectChosenCategories,
  expectFocusStaysIn,
  expectOnlyEssentialAllowed,
  expectTagsRunning,
  openAndAwaitHeaderQueries,
  openCookiePreferences,
  openRoute,
  reloadAndAwaitHeaderQueries,
  tabUntilFocused,
  withdrawCategory,
} from '../support/pages'
import { ROUTES } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']

test.describe('Cookie consent', { tag: '@privacy' }, () => {
  // Synthetic traffic never passes the consent gate: no tag would run, whatever the choice
  test.use({ extraHTTPHeaders: {} })

  test.describe('on a first visit', () => {
    test.use({ storageState: firstVisitStorageState(STOREFRONT_URL) })

    test.beforeEach(async ({ page }) => {
      await openAndAwaitHeaderQueries(page, ROUTES.home)
      await expect(consentBanner.dialog(page)).toBeVisible()
    })

    test(
      'after "only essential" the banner stays away, no tag runs and nothing optional is stored, also on the next page and after a reload',
      { tag: TAGS },
      async ({ page }) => {
        await consentBanner.answer(page, 'essentialOnly').click()
        await expectOnlyEssentialAllowed(page)

        await openAndAwaitHeaderQueries(page, ROUTES.category)
        await expectOnlyEssentialAllowed(page)

        await reloadAndAwaitHeaderQueries(page)
        await expectOnlyEssentialAllowed(page)
      }
    )

    test(
      'after "accept all" the analytics and the marketing tag run, also on the next page',
      { tag: [...TAGS, '@demo'] },
      async ({ page }) => {
        await consentBanner.answer(page, 'acceptAll').click()
        await expect(consentBanner.dialog(page)).toBeHidden()
        await expectTagsRunning(page, ['analytics', 'marketing'])

        await openRoute(page, ROUTES.category)
        await expectTagsRunning(page, ['analytics', 'marketing'])
      }
    )

    test(
      '"customise" opens the preferences with nothing chosen, and only the tag chosen there runs, also on the next page',
      { tag: [...TAGS, '@demo'] },
      async ({ page }) => {
        await consentBanner.answer(page, 'customise').click()
        await expectChosenCategories(page, [])

        await cookiePreferences.category(page, 'marketing').check()
        await cookiePreferences.save(page).click()
        await expect(cookiePreferences.dialog(page)).toBeHidden()
        await expectTagsRunning(page, ['marketing'])

        await openRoute(page, ROUTES.category)
        await expectTagsRunning(page, ['marketing'])
      }
    )

    test('the open banner breaks no rule', { tag: TAGS }, async ({ page }) => {
      await expectNoAccessibilityViolations(page)
    })

    test(
      'the open banner keeps the keyboard focus inside',
      { tag: TAGS },
      async ({ page }) => {
        await expectFocusStaysIn(consentBanner.dialog(page))
      }
    )

    test.describe('zoomed to 400%', () => {
      // What a 1280 x 1024 window shows at that zoom
      test.use({ viewport: { width: 320, height: 256 } })

      test(
        'every answer of the banner can be scrolled into view',
        { tag: ['@desktop', '@priority-medium', '@unverified'] },
        async ({ page }) => {
          for (const action of [
            'acceptAll',
            'essentialOnly',
            'customise',
          ] as const) {
            const answer = consentBanner.answer(page, action)
            await answer.scrollIntoViewIfNeeded()
            await expect(answer).toBeInViewport({ ratio: 1 })
          }
        }
      )
    })

    test(
      'a keyboard shopper accepts all cookies',
      { tag: TAGS },
      async ({ page }) => {
        await tabUntilFocused(consentBanner.answer(page, 'acceptAll'))
        await page.keyboard.press('Enter')
        await expect(consentBanner.dialog(page)).toBeHidden()

        await openCookiePreferences(page)
        await expectChosenCategories(page, ['analytics', 'marketing'])
      }
    )

    test(
      'a keyboard shopper allows only essential cookies',
      { tag: TAGS },
      async ({ page }) => {
        await tabUntilFocused(consentBanner.answer(page, 'essentialOnly'))
        await page.keyboard.press('Enter')
        await expect(consentBanner.dialog(page)).toBeHidden()

        await openCookiePreferences(page)
        await expectChosenCategories(page, [])
      }
    )

    test(
      'a keyboard shopper customises the choice and finds it in the footer’s preferences',
      { tag: TAGS },
      async ({ page }) => {
        await tabUntilFocused(consentBanner.answer(page, 'customise'))
        await page.keyboard.press('Enter')
        await expect(cookiePreferences.dialog(page)).toBeVisible()

        await tabUntilFocused(cookiePreferences.category(page, 'analytics'))
        await page.keyboard.press('Space')
        await tabUntilFocused(cookiePreferences.save(page))
        await page.keyboard.press('Enter')
        await expect(cookiePreferences.dialog(page)).toBeHidden()

        await openCookiePreferences(page)
        await expectChosenCategories(page, ['analytics'])
      }
    )
  })

  test.describe('changed later in the footer’s preferences', () => {
    for (const [category, other] of [
      ['analytics', 'marketing'],
      ['marketing', 'analytics'],
    ] as const) {
      test(
        `accepting ${category} starts only its tag, and withdrawing it stops that tag and removes its cookie while the ${other} tag runs on`,
        { tag: [...TAGS, '@demo'] },
        async ({ page }) => {
          await openAndAwaitHeaderQueries(page, ROUTES.home)
          await acceptCategory(page, category)
          await expectTagsRunning(page, [category])

          await acceptCategory(page, other)
          await expectTagsRunning(page, [category, other])

          await withdrawCategory(page, category)
          await expectTagsRunning(page, [other])
        }
      )
    }

    test(
      'the open preferences break no rule',
      { tag: TAGS },
      async ({ page }) => {
        await openRoute(page, ROUTES.home)
        await openCookiePreferences(page)

        await expectNoAccessibilityViolations(page)
      }
    )

    test(
      'the open preferences keep the keyboard focus inside, and give it back to the footer link when closed',
      { tag: TAGS },
      async ({ page }) => {
        await openRoute(page, ROUTES.home)
        await openCookiePreferences(page)
        await expectFocusStaysIn(cookiePreferences.dialog(page))

        await page.keyboard.press('Escape')
        await expect(cookiePreferences.dialog(page)).toBeHidden()
        await expect(cookiePreferences.opener(page)).toBeFocused()
      }
    )
  })
})

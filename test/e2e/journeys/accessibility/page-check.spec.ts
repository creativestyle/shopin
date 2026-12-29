/**
 * The page-level accessibility check, checked: on a page of a field, its
 * placeholder, an outlined button, outlined menu options, a card under a
 * stretched link and a text over an image, each flaw the check exists to
 * catch fails it with its own rule, and the page without a flaw passes.
 */

import {
  CONTRAST_FLAWS,
  openContrastFixture,
  readAccessibilityViolations,
} from '../support/a11y'
import { expect, test } from '../support/fixtures'

// Hover styles apply only on a device that can hover
const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe(
  'Page-level accessibility check',
  { tag: '@accessibility' },
  () => {
    test(
      'passes the fixture page without a flaw',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page)

        expect(await readAccessibilityViolations(page)).toEqual([])
      }
    )

    test(
      'fails a pale field border, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleBorder)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a field drawn only by a pale underline, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleUnderline)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a field drawn only by a pale ring, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleRing)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a field with no edge or fill to show it, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.bareField)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a field shown only by a pale fill, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleFill)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a pale placeholder, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.palePlaceholder)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['placeholder-contrast (at rest)'])
      }
    )

    test(
      'fails a placeholder pale only in a focused field',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.palePlaceholderOnFocus)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['placeholder-contrast (focus)'])
      }
    )

    test(
      'fails a button outline pale only on hover',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleBorderOnHover)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (hover)'])
      }
    )

    test(
      'fails button text pale only on hover',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleTextOnHover)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['color-contrast (hover)'])
      }
    )

    test(
      'fails a menu option with a pale outline, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleMenuItemOutline)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails a menu option whose box inside is pale, at rest only',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.paleBoxInMenuItem)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['boundary-contrast (at rest)'])
      }
    )

    test(
      'fails pale text of a card under a stretched link',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(
          page,
          CONTRAST_FLAWS.paleTextUnderStretchedLink
        )

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['color-contrast'])
      }
    )

    test(
      'fails text over an image that is too dark for some image behind it',
      { tag: TAGS },
      async ({ page }) => {
        await openContrastFixture(page, CONTRAST_FLAWS.darkTextOverImage)

        expect(
          (await readAccessibilityViolations(page)).map(({ rule }) => rule)
        ).toEqual(['color-contrast-unmeasured (at rest)'])
      }
    )
  }
)

/**
 * The product gallery's video and 360° view: the video plays in place with the browser's controls, its poster and a
 * visible focus; the 360° view opens in place, shows its keyboard focus and turns from the keyboard. On the phone the
 * gallery is a carousel, on the desktop a grid.
 */

import { expect, test } from '../support/fixtures'
import {
  expectFocusRingAboveContent,
  openRoute,
  playVideo,
  productPage,
} from '../support/pages'
import { PRODUCT_MEDIA } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-medium', '@unverified']

test.describe('Product gallery', { tag: '@browse' }, () => {
  test(
    'the product video plays in the gallery from the keyboard, with controls, a poster and its focus shown',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !PRODUCT_MEDIA?.videoAlt,
        'the test data names no product the CMS of the run links a video to'
      )
      await openRoute(page, PRODUCT_MEDIA!.path)
      const video = productPage.video(page, PRODUCT_MEDIA!.videoAlt!)

      await expect(video).toHaveAttribute('controls')
      await expect(video).toHaveAttribute('poster', /\S/)
      await playVideo(video)
      await expectFocusRingAboveContent(video)
    }
  )

  test(
    'the 360° view opens in place from the keyboard, shows its focus and turns with the arrow keys',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !PRODUCT_MEDIA,
        'the test data names no product with a 360° view'
      )
      await openRoute(page, PRODUCT_MEDIA!.path)

      await productPage.openSpin(page).focus()
      await page.keyboard.press('Enter')
      const spin = productPage.spin(page, PRODUCT_MEDIA!.spinAlt)
      await expectFocusRingAboveContent(spin)
      await expect(spin).toHaveAttribute('aria-valuenow', '1')

      await page.keyboard.press('ArrowRight')
      await expect(spin).toHaveAttribute('aria-valuenow', '2')
      await page.keyboard.press('ArrowLeft')
      await expect(spin).toHaveAttribute('aria-valuenow', '1')
    }
  )
})

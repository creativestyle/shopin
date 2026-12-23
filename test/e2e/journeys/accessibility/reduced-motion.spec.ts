/**
 * Reduced motion: with the shopper's reduced-motion setting, a dialog, a
 * drawer, a sheet, an accordion, a global message and a carousel show, hide
 * and move with nothing running longer than 0.01 s, and stay usable. Without
 * the setting they animate as before.
 */

import {
  expectFocusInside,
  expectMotion,
  expectNoMotion,
  recordMotion,
} from '../support/a11y'
import { expect, test } from '../support/fixtures'
import { t } from '../support/i18n'
import {
  addToBasketAndOpenSheet,
  addToCartDialog,
  carousel,
  categoryPage,
  closeGlobalMessage,
  closeWithEscape,
  collapseProductDetails,
  expandProductDetails,
  findProducts,
  findProductUrl,
  globalMessage,
  moveCarousel,
  openFilterDrawer,
  openGalleryAtSecondImage,
  openRoute,
  openSearch,
  productGallery,
  productPage,
  saveToWishlist,
  searchPopup,
} from '../support/pages'
import { ROUTES, TEST_DATA } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-medium', '@unverified']
const NO_CAROUSEL = 'the test data names no carousel on the home page'
const NO_GALLERY = 'the test data names no product with a gallery to walk'

test.describe('Reduced motion requested', { tag: '@accessibility' }, () => {
  test.use({ reducedMotion: 'reduce' })

  test(
    'the search dialog opens and closes without animation, focus going into its field',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      const dialog = searchPopup.dialog(page)

      expectNoMotion(await recordMotion(page, dialog, () => openSearch(page)))
      await expect(searchPopup.input(page)).toBeFocused()

      expectNoMotion(
        await recordMotion(page, dialog, () => closeWithEscape(page, dialog))
      )
    }
  )

  test(
    'the product gallery opens at an image after the first without sliding to it, and closes without animation',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!TEST_DATA.galleryProduct, NO_GALLERY)
      await openRoute(page, ROUTES.galleryProduct!)
      const gallery = productGallery.dialog(page)

      expectNoMotion(
        await recordMotion(page, gallery, () =>
          openGalleryAtSecondImage(
            page,
            TEST_DATA.galleryProduct!.firstImageAlt
          )
        )
      )
      await expectFocusInside(gallery)

      expectNoMotion(
        await recordMotion(page, gallery, () => closeWithEscape(page, gallery))
      )
    }
  )

  test(
    'the filter drawer opens and closes without animation, focus going in and back',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.browseCategory)
      const drawer = categoryPage.filterDrawer(page)

      expectNoMotion(
        await recordMotion(page, drawer, () => openFilterDrawer(page))
      )
      await expectFocusInside(drawer)

      expectNoMotion(
        await recordMotion(page, drawer, () => closeWithEscape(page, drawer))
      )
      await expect(categoryPage.allFilters(page)).toBeFocused()
    }
  )

  test(
    'the add-to-cart sheet opens and closes without animation, focus going in and back',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, await findProductUrl(page))
      const sheet = addToCartDialog.dialog(page)

      expectNoMotion(
        await recordMotion(page, sheet, () => addToBasketAndOpenSheet(page))
      )
      await expectFocusInside(sheet)

      expectNoMotion(
        await recordMotion(page, sheet, () => closeWithEscape(page, sheet))
      )
      await expect(productPage.addToBasket(page)).toBeFocused()
    }
  )

  test(
    'the product details accordion expands without animation',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, await findProductUrl(page))
      await collapseProductDetails(page)

      expectNoMotion(
        await recordMotion(page, productPage.details(page), () =>
          expandProductDetails(page)
        )
      )
    }
  )

  test(
    'the message after saving to the wishlist shows and closes without animation',
    { tag: TAGS },
    async ({ page }) => {
      const [{ name }] = await findProducts(page, 1)
      const text = t('wishlist.addSuccess')
      const message = globalMessage.message(page, text)

      expectNoMotion(
        await recordMotion(page, message, () => saveToWishlist(page, name))
      )
      await expect(message).toBeVisible()

      expectNoMotion(
        await recordMotion(page, message, () => closeGlobalMessage(page, text))
      )
    }
  )

  test(
    'a carousel moves on without animation',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!TEST_DATA.homeCarouselLink, NO_CAROUSEL)
      await openRoute(page, ROUTES.home)
      const region = carousel.region(page, TEST_DATA.homeCarouselLink!)

      expectNoMotion(
        await recordMotion(page, carousel.slides(region), () =>
          moveCarousel(region)
        )
      )
    }
  )
})

test.describe('Reduced motion not requested', { tag: '@accessibility' }, () => {
  test.use({ reducedMotion: 'no-preference' })

  test(
    'the search dialog animates opening and closing',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      const dialog = searchPopup.dialog(page)

      expectMotion(await recordMotion(page, dialog, () => openSearch(page)))
      expectMotion(
        await recordMotion(page, dialog, () => closeWithEscape(page, dialog))
      )
    }
  )

  test(
    'the product gallery animates opening and closing',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!TEST_DATA.galleryProduct, NO_GALLERY)
      await openRoute(page, ROUTES.galleryProduct!)
      const gallery = productGallery.dialog(page)

      expectMotion(
        await recordMotion(page, gallery, () =>
          openGalleryAtSecondImage(
            page,
            TEST_DATA.galleryProduct!.firstImageAlt
          )
        )
      )
      expectMotion(
        await recordMotion(page, gallery, () => closeWithEscape(page, gallery))
      )
    }
  )

  test(
    'the filter drawer animates opening and closing',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.browseCategory)
      const drawer = categoryPage.filterDrawer(page)

      expectMotion(
        await recordMotion(page, drawer, () => openFilterDrawer(page))
      )
      expectMotion(
        await recordMotion(page, drawer, () => closeWithEscape(page, drawer))
      )
    }
  )

  test(
    'the add-to-cart sheet animates opening and closing',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, await findProductUrl(page))
      const sheet = addToCartDialog.dialog(page)

      expectMotion(
        await recordMotion(page, sheet, () => addToBasketAndOpenSheet(page))
      )
      expectMotion(
        await recordMotion(page, sheet, () => closeWithEscape(page, sheet))
      )
    }
  )

  test(
    'the product details accordion animates expanding',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, await findProductUrl(page))
      await collapseProductDetails(page)

      expectMotion(
        await recordMotion(page, productPage.details(page), () =>
          expandProductDetails(page)
        )
      )
    }
  )

  test(
    'the message after saving to the wishlist animates in and out',
    { tag: TAGS },
    async ({ page }) => {
      const [{ name }] = await findProducts(page, 1)
      const text = t('wishlist.addSuccess')
      const message = globalMessage.message(page, text)

      expectMotion(
        await recordMotion(page, message, () => saveToWishlist(page, name))
      )
      expectMotion(
        await recordMotion(page, message, () => closeGlobalMessage(page, text))
      )
    }
  )

  test(
    'a carousel scrolls smoothly to its next slides',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!TEST_DATA.homeCarouselLink, NO_CAROUSEL)
      await openRoute(page, ROUTES.home)
      const region = carousel.region(page, TEST_DATA.homeCarouselLink!)

      expectMotion(
        await recordMotion(page, carousel.slides(region), () =>
          moveCarousel(region)
        )
      )
    }
  )
})

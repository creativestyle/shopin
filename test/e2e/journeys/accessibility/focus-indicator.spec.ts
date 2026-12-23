/**
 * Keyboard focus indicator: each group of controls, reached with Tab, shows a
 * ring a keyboard user sees, measured in the browser: at least 2 px, 3:1
 * against the colours beside it, not cut off by its container. Carousel
 * arrows appear once they have focus.
 */

import { expectVisibleFocusIndicator, tabTo } from '../support/a11y'
import { expect, SIGNS_IN, signedInTest, test } from '../support/fixtures'
import {
  accountPages,
  authPages,
  carousel,
  categoryPage,
  contentTeasers,
  cookiePreferences,
  focusedIn,
  galleryDialog,
  languageSwitcher,
  layout,
  mainNavigation,
  openCookiePreferences,
  openPhoneMenu,
  openRoute,
  openSearch,
  productCards,
  productList,
  productPage,
  readFilterMenuName,
  readOptionPerGroup,
  readUniqueGalleryAlt,
  readUniqueProductName,
  searchPopup,
  signInAs,
} from '../support/pages'
import { HOME_TEASERS, ROUTES, TEST_DATA } from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']
const DESKTOP_TAGS = ['@desktop', '@priority-high', '@unverified']
const PHONE_TAGS = ['@mobile', '@priority-high', '@unverified']
const SIGN_IN_TAGS = [...TAGS, '@sign-in']
const NO_HOME_TEASERS =
  'only the English home page of the mock CMS shows the teaser showcase'

test.describe('Keyboard focus indicator', { tag: '@accessibility' }, () => {
  test(
    "the header's links and buttons show a focus indicator",
    { tag: TAGS },
    async ({ page, isMobile }) => {
      await openRoute(page, ROUTES.home)
      // A shop without sign-in has no account link
      const account = SIGNS_IN ? [layout.accountLink(page)] : []
      const controls = isMobile
        ? [
            mainNavigation.menuButton(page),
            ...account,
            mainNavigation.logo(page),
            searchPopup.opener(page),
            layout.cartLink(page),
          ]
        : [
            mainNavigation.logo(page),
            searchPopup.opener(page),
            languageSwitcher.headerOpener(page),
            ...account,
            layout.wishlistLink(page),
            layout.cartLink(page),
          ]

      for (const control of controls) {
        await tabTo(control)
        await expectVisibleFocusIndicator(control)
      }
    }
  )

  test(
    'the search field shows a focus indicator once the search opens',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openSearch(page)
      await tabTo(searchPopup.input(page))

      await expectVisibleFocusIndicator(searchPopup.input(page))
    }
  )

  test(
    'a product tile shows a focus indicator inside its frame',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      const name = await readUniqueProductName(productList.tiles(page))
      await tabTo(productList.tile(page, name))

      await expectVisibleFocusIndicator(productList.tile(page, name))
    }
  )

  test(
    'a white button on a product image shows a focus indicator against the button and the image',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      const name = await readUniqueProductName(productList.tiles(page))
      const wishlistToggle = productCards.wishlistToggle(
        layout.main(page),
        name
      )
      await tabTo(wishlistToggle)

      await expectVisibleFocusIndicator(wishlistToggle)
    }
  )

  test(
    'carousel arrows appear on keyboard focus and show a focus indicator',
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      test.skip(!HOME_TEASERS, NO_HOME_TEASERS)
      await openRoute(page, ROUTES.home)
      const next = carousel.next(page, HOME_TEASERS?.carouselTileLink ?? '')
      await expect(next).toHaveCSS('opacity', '0')
      await tabTo(next)

      await expect(next).toHaveCSS('opacity', '1')
      await expectVisibleFocusIndicator(next)
    }
  )

  test(
    "a carousel's slide list shows a focus indicator when it takes the arrow keys",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!HOME_TEASERS, NO_HOME_TEASERS)
      await openRoute(page, ROUTES.home)
      const slides = carousel.slides(page, HOME_TEASERS?.carouselTileLink ?? '')
      await tabTo(slides)

      await expectVisibleFocusIndicator(slides)
    }
  )

  test(
    'linked images show a focus indicator inside their rounded frame',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!HOME_TEASERS, NO_HOME_TEASERS)
      await openRoute(page, ROUTES.home)

      for (const name of [
        HOME_TEASERS?.imageLink ?? '',
        HOME_TEASERS?.carouselTileLink ?? '',
      ]) {
        await tabTo(contentTeasers.link(page, name))
        await expectVisibleFocusIndicator(contentTeasers.link(page, name))
      }
    }
  )

  test(
    "a product page's accordion trigger shows a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.multiVariantProductShown,
        'the integration names no product with several variants'
      )
      await openRoute(page, ROUTES.multiVariantProductShown ?? '')
      await tabTo(productPage.detailsToggle(page))

      await expectVisibleFocusIndicator(productPage.detailsToggle(page))
    }
  )

  test(
    "a product's option selectors show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.multiVariantProductShown,
        'the integration names no product with several variants'
      )
      await openRoute(page, ROUTES.multiVariantProductShown ?? '')

      for (const { group, option } of await readOptionPerGroup(page)) {
        await tabTo(productPage.option(page, group, option))
        await expectVisibleFocusIndicator(
          productPage.option(page, group, option)
        )
      }
    }
  )

  test(
    "a product gallery's image and the full-screen gallery's close button show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.multiVariantProductShown,
        'the integration names no product with several variants'
      )
      await openRoute(page, ROUTES.multiVariantProductShown ?? '')
      const image = productPage.imageOpener(
        page,
        await readUniqueGalleryAlt(page)
      )
      await tabTo(image)
      await expectVisibleFocusIndicator(image)
      await image.press('Enter')
      await expect(galleryDialog.dialog(page)).toBeVisible()
      await tabTo(galleryDialog.close(page))

      await expectVisibleFocusIndicator(galleryDialog.close(page))
    }
  )

  test(
    "the full-screen gallery's thumbnails show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.severalImagesProduct,
        'the integration names no product with several images'
      )
      await openRoute(page, ROUTES.severalImagesProduct ?? '')
      await productPage
        .imageOpener(page, await readUniqueGalleryAlt(page))
        .press('Enter')
      await expect(galleryDialog.dialog(page)).toBeVisible()
      await tabTo(galleryDialog.shownThumbnail(page))

      await expectVisibleFocusIndicator(galleryDialog.shownThumbnail(page))
    }
  )

  test(
    'the sort dropdown and its options show a focus indicator',
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      await tabTo(categoryPage.sortBy(page))
      await expectVisibleFocusIndicator(categoryPage.sortBy(page))
      await categoryPage.sortBy(page).press('Enter')

      await expectVisibleFocusIndicator(focusedIn(categoryPage.sortMenu(page)))
    }
  )

  test(
    'the filter menus and their options show a focus indicator',
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      const opener = categoryPage.filterMenuOpener(
        page,
        await readFilterMenuName(page)
      )
      await tabTo(opener)
      await expectVisibleFocusIndicator(opener)
      await opener.press('Enter')

      await expectVisibleFocusIndicator(
        focusedIn(categoryPage.filterMenu(page))
      )
    }
  )

  test(
    "the filters' radio buttons and checkboxes show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.browseCategory)
      await categoryPage.allFilters(page).click()
      await expect(categoryPage.filterDrawer(page)).toBeVisible()
      await categoryPage.drawerSort(page).click()
      await tabTo(categoryPage.drawerSortChoice(page))
      await expectVisibleFocusIndicator(categoryPage.drawerSortChoice(page))
      await categoryPage.facet(page, TEST_DATA.browse.filter.facet).click()
      const option = categoryPage.facetOption(
        page,
        TEST_DATA.browse.filter.option
      )
      await tabTo(option)

      await expectVisibleFocusIndicator(option)
    }
  )

  test(
    "the phone menu's entries and buttons show a focus indicator",
    { tag: PHONE_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openPhoneMenu(page)

      for (const control of [
        mainNavigation.close(page),
        mainNavigation.menuEntry(page, TEST_DATA.browse.navigationItem),
        languageSwitcher.blockOpener(mainNavigation.menu(page)),
      ]) {
        await tabTo(control)
        await expectVisibleFocusIndicator(control)
      }
    }
  )

  test(
    "a dialog's close button shows a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openCookiePreferences(page)
      await tabTo(cookiePreferences.close(page))

      await expectVisibleFocusIndicator(cookiePreferences.close(page))
    }
  )

  test('a switch shows a focus indicator', { tag: TAGS }, async ({ page }) => {
    await openRoute(page, ROUTES.home)
    await openCookiePreferences(page)
    const analytics = cookiePreferences.category(page, 'analytics')
    await tabTo(analytics)

    await expectVisibleFocusIndicator(analytics)
  })

  signedInTest(
    "My Data's section links show a focus indicator",
    { tag: SIGN_IN_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.accountMyData)
      const link = accountPages.myDataSection(page, 'personalDataLabel')
      await tabTo(link)

      await expectVisibleFocusIndicator(link)
    }
  )

  test(
    "a message's close button shows a focus indicator",
    { tag: SIGN_IN_TAGS },
    async ({ page, newAccount }) => {
      await openRoute(page, ROUTES.signIn)
      await signInAs(page, newAccount)
      await tabTo(authPages.closeSignedInMessage(page))

      await expectVisibleFocusIndicator(authPages.closeSignedInMessage(page))
    }
  )
})

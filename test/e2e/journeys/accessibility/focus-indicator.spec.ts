/**
 * Keyboard focus indicator: each group of controls, reached with Tab, shows a
 * ring a keyboard user sees, measured in the browser and on the screen: 2 px
 * around a control or 3 px inside it, 3:1 against the colours beside it, not
 * cut off, in forced colours too. Carousel arrows appear once they have focus.
 */

import {
  expectVisibleActiveOption,
  expectVisibleFocusIndicator,
  expectVisibleHighlight,
  tabTo,
} from '../support/a11y'
import { addProductToCart } from '../support/checkout'
import { expect, SIGNS_IN, signedInTest, test } from '../support/fixtures'
import { LOCALE } from '../support/i18n'
import {
  accountPages,
  addToCartDialog,
  applyPromoCode,
  authPages,
  carousel,
  cartPage,
  categoryPage,
  checkoutPages,
  contentTeasers,
  cookiePreferences,
  focusedIn,
  galleryDialog,
  languageSwitcher,
  layout,
  mainNavigation,
  openCookiePreferences,
  openLanguageList,
  openPhoneMenu,
  openRoute,
  openSearch,
  openSortMenu,
  productCards,
  productList,
  productPage,
  promoCodeSection,
  readFilterMenuNames,
  readNames,
  readOnlyCartLine,
  readOptionPerGroup,
  readUniqueGalleryAlt,
  readUniqueProductName,
  searchPopup,
  signInAs,
} from '../support/pages'
import {
  HOME_TEASERS,
  INVALID_DISCOUNT_CODE,
  ROUTES,
  TEST_DATA,
} from '../support/test-data'

const TAGS = ['@desktop', '@mobile', '@priority-high', '@unverified']
const DESKTOP_TAGS = ['@desktop', '@priority-high', '@unverified']
const PHONE_TAGS = ['@mobile', '@priority-high', '@unverified']
const SIGN_IN_TAGS = [...TAGS, '@sign-in']
const NO_HOME_TEASERS =
  'only the English home page of the mock CMS shows the teaser showcase'
const NO_VARIANTS = 'the integration names no product with several variants'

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
            // Shown while entries lie out of view: right after the logo, before other steps scroll them in
            ...(TEST_DATA.navigationOverflows
              ? [mainNavigation.scrollRight(page)]
              : []),
            searchPopup.opener(page),
            languageSwitcher.headerOpener(page),
            ...account,
            layout.wishlistLink(page),
            layout.cartLink(page),
          ]

      for (const control of controls) {
        await expect(control).toBeVisible()
        await tabTo(control)
        await expectVisibleFocusIndicator(control)
      }
    }
  )

  test(
    'the open language list shows a focus indicator on the option it is on, until Tab leaves the list',
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      const option = languageSwitcher.option(layout.header(page), LOCALE)
      await tabTo(languageSwitcher.headerOpener(page))
      await languageSwitcher.headerOpener(page).press('Enter')
      await expectVisibleActiveOption(option)
      // The list stays open: only the control Tab moves to may show a ring
      await page.keyboard.press('Tab')

      await expect(option).toHaveCSS('outline-style', 'none')
    }
  )

  test(
    'the language list opened with the mouse shows no focus ring',
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)
      await openLanguageList(page)

      await expect(
        languageSwitcher.option(layout.header(page), LOCALE)
      ).toHaveCSS('outline-style', 'none')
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
        HOME_TEASERS?.brandLink ?? '',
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
      test.skip(!ROUTES.multiVariantProductShown, NO_VARIANTS)
      await openRoute(page, ROUTES.multiVariantProductShown ?? '')
      await tabTo(productPage.detailsToggle(page))

      await expectVisibleFocusIndicator(productPage.detailsToggle(page))
    }
  )

  test(
    "a product's option selectors show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!ROUTES.multiVariantProductShown, NO_VARIANTS)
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
      test.skip(!ROUTES.multiVariantProductShown, NO_VARIANTS)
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
    "on the phone, Tab brings the gallery's next image into view with its focus indicator",
    { tag: PHONE_TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.severalImagesProduct,
        'the integration names no product with several images'
      )
      await openRoute(page, ROUTES.severalImagesProduct ?? '')
      // The image named once is the first: Tab goes on to the second, mostly out of view
      await tabTo(
        productPage.imageOpener(page, await readUniqueGalleryAlt(page))
      )
      await page.keyboard.press('Tab')

      await expectVisibleFocusIndicator(focusedIn(layout.main(page)))
    }
  )

  test(
    "the gallery's image cropped above Load more shows its focus indicator on its frame",
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.croppedPreviewProduct,
        'the integration names no product with more images than the gallery shows at first'
      )
      await openRoute(page, ROUTES.croppedPreviewProduct ?? '')
      await tabTo(productPage.loadMorePhotos(page))
      // The cropped image comes just before Load more
      await page.keyboard.press('Shift+Tab')

      await expectVisibleFocusIndicator(focusedIn(layout.main(page)))
    }
  )

  test(
    "the full-screen gallery's thumbnails show a focus indicator, the faded ones too",
    { tag: TAGS },
    async ({ page }) => {
      test.skip(
        !ROUTES.severalImagesProduct,
        'the integration names no product with several images'
      )
      await openRoute(page, ROUTES.severalImagesProduct ?? '')
      const alt = await readUniqueGalleryAlt(page)
      await productPage.imageOpener(page, alt).press('Enter')
      await expect(galleryDialog.dialog(page)).toBeVisible()
      await tabTo(galleryDialog.thumbnail(page, alt))
      await expectVisibleFocusIndicator(galleryDialog.thumbnail(page, alt))
      // Shows the next image: the first one's thumbnail fades
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await expect(galleryDialog.thumbnail(page, alt)).toHaveAttribute(
        'aria-pressed',
        'false'
      )
      await tabTo(galleryDialog.thumbnail(page, alt))

      await expectVisibleFocusIndicator(galleryDialog.thumbnail(page, alt))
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
    "the sort dropdown marks the option under the pointer as it marks the keyboard's",
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)
      // After a click on the page, focus moved by script no longer matches :focus-visible, as for any mouse user
      await layout.footer(page).click({ position: { x: 1, y: 1 } })
      await openSortMenu(page)
      const labels = await readNames(categoryPage.sortOptions(page))
      const option = categoryPage.sortOptionLabelled(page, labels.at(-1) ?? '')
      await option.hover()

      await expectVisibleHighlight(option)
    }
  )

  test(
    'the filter menus and their options show a focus indicator',
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await openRoute(page, ROUTES.category)

      // One menu per facet the toolbar shows: colours, sizes and plain lists
      for (const facet of await readFilterMenuNames(page)) {
        const opener = categoryPage.filterMenuOpener(page, facet)
        await tabTo(opener)
        await expectVisibleFocusIndicator(opener)
        await opener.press('Enter')
        await expectVisibleFocusIndicator(
          focusedIn(categoryPage.filterMenu(page))
        )
        await page.keyboard.press('Escape')
        // The menu hands focus back to its opener once it closed
        await expect(opener).toBeFocused()
      }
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
    "an open phone-menu accordion's first and last links show a focus indicator",
    { tag: PHONE_TAGS },
    async ({ page }) => {
      test.skip(
        !TEST_DATA.menuHasFourthLevel,
        "the integration's categories open no accordion in the phone menu"
      )
      await openRoute(page, ROUTES.home)
      await openPhoneMenu(page)
      await mainNavigation
        .menuEntry(page, TEST_DATA.browse.navigationItem)
        .click()
      const [subcategory = ''] = await readNames(
        mainNavigation.levelEntries(page)
      )
      await mainNavigation.menuEntry(page, subcategory).click()
      const [accordion = ''] = await readNames(
        mainNavigation.closedAccordions(page)
      )
      await mainNavigation.menuEntry(page, accordion).click()
      const links = await readNames(
        mainNavigation.accordionLinks(page, accordion)
      )

      for (const name of [links[0] ?? '', links.at(-1) ?? '']) {
        await tabTo(mainNavigation.accordionLink(page, accordion, name))
        await expectVisibleFocusIndicator(
          mainNavigation.accordionLink(page, accordion, name)
        )
      }
    }
  )

  test(
    "the cart's quantity buttons and promo code field show a focus indicator",
    { tag: TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await openRoute(page, ROUTES.cart)
      const name = await readOnlyCartLine(layout.main(page))
      await promoCodeSection.opener(page).click()
      // Apply waits for a code
      await promoCodeSection.input(page).fill(INVALID_DISCOUNT_CODE)

      for (const control of [
        cartPage.increaseLineQuantity(page, name, 2),
        promoCodeSection.input(page),
        promoCodeSection.apply(page),
      ]) {
        await tabTo(control)
        await expectVisibleFocusIndicator(control)
      }
    }
  )

  test(
    'the scrolling content of the add-to-cart sheet shows a focus indicator',
    { tag: TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await expect(addToCartDialog.dialog(page, 1)).toBeVisible()
      await tabTo(addToCartDialog.content(page))

      await expectVisibleFocusIndicator(addToCartDialog.content(page))
    }
  )

  test(
    "the checkout summary's scrolling product list shows a focus indicator",
    { tag: DESKTOP_TAGS },
    async ({ page }) => {
      await addProductToCart(page)
      await openRoute(page, ROUTES.checkoutStep('billing'))
      await tabTo(checkoutPages.orderSummaryList(page))

      await expectVisibleFocusIndicator(checkoutPages.orderSummaryList(page))
    }
  )

  test(
    "an applied promo code's Remove button shows a focus indicator after a reload",
    { tag: TAGS },
    async ({ page }) => {
      const { code } = TEST_DATA.discountCode
      await addProductToCart(page)
      await openRoute(page, ROUTES.cart)
      await applyPromoCode(page, code)
      await expect(promoCodeSection.applied(page, code)).toBeVisible()
      // Without the message a code just applied shows, the button ends the panel
      await openRoute(page, ROUTES.cart)
      await tabTo(promoCodeSection.remove(page, code))

      await expectVisibleFocusIndicator(promoCodeSection.remove(page, code))
    }
  )

  test(
    'in forced colours, a ring over an image keeps two colours, in the light and the dark palette',
    { tag: TAGS },
    async ({ page }) => {
      test.skip(!ROUTES.multiVariantProductShown, NO_VARIANTS)
      await openRoute(page, ROUTES.multiVariantProductShown ?? '')
      const image = productPage.imageOpener(
        page,
        await readUniqueGalleryAlt(page)
      )

      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ forcedColors: 'active', colorScheme })
        await tabTo(image)
        await expectVisibleFocusIndicator(image)
      }
    }
  )

  test(
    'in forced colours, a quantity button and a form field keep a focus indicator',
    { tag: TAGS },
    async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' })
      await addProductToCart(page)
      await openRoute(page, ROUTES.cart)
      const name = await readOnlyCartLine(layout.main(page))
      await promoCodeSection.opener(page).click()

      for (const control of [
        cartPage.increaseLineQuantity(page, name, 2),
        promoCodeSection.input(page),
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

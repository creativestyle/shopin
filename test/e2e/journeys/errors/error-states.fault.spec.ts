/**
 * Error states of a failing backend, forced through the fault proxy: a failed
 * category request, a category and a product request the BFF refuses (no retry
 * then), header and footer content that cannot be loaded, an order
 * the BFF cannot place yet after payment, and a BFF
 * that closes every connection unanswered. The shopper sees a translated
 * message without technical detail, and the shop works again once the backend
 * answers.
 * A card whose product cannot be read says so in its variant sheet.
 */

import { prepareCheckout, startPaymentThroughBff } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  atPath,
  checkoutPages,
  errorState,
  expectNoTechnicalDetail,
  expireStorefrontCache,
  layout,
  openRoute,
  orderCompletePage,
  productCards,
  productList,
  productPage,
  readUniqueProductName,
  retryWithoutReload,
  siteFrame,
  storefrontStatus,
  variantSheet,
} from '../support/pages'
import { BFF_ROUTES, ROUTES } from '../support/test-data'
import { TEST_DATA } from '../support/test-data'

test.describe('Error states: a failing backend', { tag: '@errors' }, () => {
  test(
    'a category whose data request fails shows a message without technical detail, and lists its products once it answers and the shopper retries',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      // The storefront would serve the category's earlier answer from its cache
      await expireStorefrontCache(request)
      await faults.fail(BFF_ROUTES.productCollection)

      await openRoute(page, ROUTES.category, { heading: false })

      await expect(errorState.message(page)).toBeVisible()
      await expect(productList.tiles(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await retryWithoutReload(
        page,
        faults,
        BFF_ROUTES.productCollection,
        productList.tiles(page)
      )
      await expect(errorState.message(page)).toHaveCount(0)
    }
  )

  test(
    'a category whose data request is refused shows the load-failed message without technical detail and offers no retry',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      await expireStorefrontCache(request)
      // 400, not 404: a 404 renders the not-found page
      await faults.fail(BFF_ROUTES.productCollection, { status: 400 })

      await openRoute(page, ROUTES.category, { heading: false })

      await expect(errorState.refused(page)).toBeVisible()
      await expect(errorState.retry(page)).toHaveCount(0)
      await expect(productList.tiles(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 400)
    }
  )

  test(
    'a product whose data request is refused shows the load-failed message without technical detail and offers no retry',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      await expireStorefrontCache(request)
      // 400, not 404: a 404 renders the not-found page
      await faults.fail(BFF_ROUTES.product, { status: 400 })

      await openRoute(page, ROUTES.discountedProduct, { heading: false })

      await expect(errorState.refused(page)).toBeVisible()
      await expect(errorState.retry(page)).toHaveCount(0)
      await expect(productPage.addToBasket(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 400)
    }
  )

  for (const [listing, route] of [
    ['category', ROUTES.category],
    ['search results', ROUTES.search(TEST_DATA.searchTerm)],
  ]) {
    test(
      `a product a ${listing} card cannot read shows a message in the variant sheet, and a retry opens the choice`,
      { tag: ['@desktop', '@priority-high', '@unverified'] },
      async ({ page, faults }) => {
        await openRoute(page, route)
        const name = await readUniqueProductName(productList.tiles(page))
        await faults.fail(BFF_ROUTES.product, { status: 503 })

        const sheet = variantSheet.dialog(page, name)
        await variantSheet.open(page, name)
        await expect(variantSheet.loadFailed(sheet)).toBeVisible()
        await expectNoTechnicalDetail(page, 503)

        await faults.reset()
        await variantSheet.retry(sheet).click()
        await expect(variantSheet.optionGroups(sheet)).not.toHaveCount(0)
        // Closed, the page behind it is still there
        await page.keyboard.press('Escape')
        await expect(
          productCards.addToBasket(layout.main(page), name)
        ).toBeFocused()
      }
    )
  }

  test(
    'a paid payment whose order the BFF cannot place yet shows only the translated message, and is placed once it answers',
    { tag: ['@desktop', '@priority-critical', '@places-order', '@unverified'] },
    async ({ page, faults }) => {
      await prepareCheckout(page)
      const paymentId = await startPaymentThroughBff(page)
      await faults.fail(BFF_ROUTES.paymentReturn, { method: 'POST' })

      // The mock provider's pay link returns with result=paid
      await openRoute(page, `${ROUTES.paymentReturn(paymentId)}&result=paid`)

      // The text reads the same before any answer: wait until the page has handled the failure
      await expect.poll(() => faults.totalHits()).toBeGreaterThan(0)
      await expect(checkoutPages.paymentProcessing(page)).toHaveAttribute(
        'aria-busy',
        'false'
      )
      await expect(checkoutPages.paymentProcessing(page)).toBeVisible()
      await expectNoTechnicalDetail(page, 500)

      // The return page asks again every 2 s
      await faults.reset()
      await expect(page).toHaveURL(atPath(ROUTES.checkoutComplete), {
        timeout: 15_000,
      })
      await expect(orderCompletePage.heading(page)).toBeVisible()
      await expect(orderCompletePage.orderNumber(page)).toBeVisible()
    }
  )

  test(
    'with every BFF connection dropped a product page shows a message instead of failing, and shows the product once the BFF is back and the shopper retries',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      // The layout's store config stays cached, as on a running shop; only the product data is fetched again
      expect(await storefrontStatus(request, ROUTES.discountedProduct)).toBe(
        200
      )
      await expireStorefrontCache(request)
      await faults.drop(BFF_ROUTES.all)

      await openRoute(page, ROUTES.discountedProduct, { heading: false })

      await expect(errorState.message(page)).toBeVisible()
      await expect(productPage.addToBasket(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page)

      await faults.reset()
      await retryWithoutReload(
        page,
        faults,
        BFF_ROUTES.all,
        productPage.addToBasket(page)
      )
      await expect(errorState.message(page)).toHaveCount(0)
    }
  )

  test(
    'with the header and footer content failing the home page renders its header and the fallback footer, not the error page, and the CMS footer once the content answers',
    { tag: ['@desktop', '@priority-high', '@unverified'] },
    async ({ page, request, faults }) => {
      // The storefront would serve the header and footer it cached earlier
      await expireStorefrontCache(request)
      await faults.fail(BFF_ROUTES.contentHeader, { status: 503 })
      await faults.fail(BFF_ROUTES.contentFooter, { status: 503 })

      await openRoute(page, ROUTES.home, { heading: false })

      await expect(siteFrame.logo(page)).toBeVisible()
      await expect(siteFrame.fallbackCopyright(page)).toBeVisible()
      await expect(errorState.message(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 503)

      await faults.reset()
      await expireStorefrontCache(request)
      await page.reload()
      await expect(layout.footer(page)).toBeVisible()
      await expect(siteFrame.fallbackCopyright(page)).toHaveCount(0)
    }
  )
})

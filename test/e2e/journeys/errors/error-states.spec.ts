/**
 * Error states the shopper reaches without a failing backend: an unknown
 * product, a sold-out variant, a cart cookie of a cart that is gone; and the
 * correlation id every BFF answer carries for browser code to read.
 */

import { randomUUID } from 'node:crypto'
import { CORRELATION_ID_HEADER } from '@config/constants'
import {
  bffApi,
  bffResponse,
  cartProductIds,
  outdateGuestCartCookie,
  readCorrelationIdInBrowser,
  readGuestCartCookie,
  UUID_V4,
} from '../support/bff-api'
import { addProductToCart } from '../support/checkout'
import { expect, test } from '../support/fixtures'
import {
  addToCartDialog,
  cartPage,
  notFoundPage,
  openRoute,
  pickOtherVariant,
  productList,
  productPage,
  sendsNoBffRequest,
  readCartLineNames,
} from '../support/pages'
import { t } from '../support/i18n'
import { BFF_ROUTES, ROUTES } from '../support/test-data'

test.describe('Error states', { tag: '@errors' }, () => {
  test(
    'an unknown product URL shows the not-found page with status 404',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(ROUTES.unknownProduct)

      expect(response?.status(), 'status of the unknown product').toBe(404)
      await expect(notFoundPage.heading(page)).toBeVisible()
      await expect(productPage.addToBasket(page)).toHaveCount(0)
    }
  )

  test(
    'an unknown category URL shows the not-found page with status 404',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      const response = await page.goto(ROUTES.unknownCategory)

      expect(response?.status(), 'status of the unknown category').toBe(404)
      await expect(notFoundPage.heading(page)).toBeVisible()
      await expect(productList.tiles(page)).toHaveCount(0)
    }
  )

  test(
    'a sold-out variant cannot be added to the cart',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page }) => {
      test.skip(
        !ROUTES.partlySoldOutProduct,
        'the integration’s test data has no product with a sold-out option'
      )

      await openRoute(page, ROUTES.partlySoldOutProduct!)
      await expect(productPage.addToBasket(page)).toBeEnabled()
      await pickOtherVariant(page, 'outOfStock')

      await expect(productPage.addToBasket(page)).toBeDisabled()
      await expect(productPage.soldOutMessage(page)).toBeVisible()
      await expect(productPage.addToBasket(page)).toHaveAccessibleDescription(
        t('product.buyBox.variantOutOfStock')
      )

      // Still focusable, so a keyboard shopper can try it
      await productPage.addToBasket(page).focus()
      await sendsNoBffRequest(page, 'POST', '/cart/items', () =>
        page.keyboard.press('Enter')
      )

      await expect(productPage.addToBasket(page)).toBeFocused()
      await expect(addToCartDialog.dialog(page)).toHaveCount(0)
      expect(
        await cartProductIds(bffApi(page.context().request)),
        'the cart after the refused add'
      ).toEqual([])
    }
  )

  test(
    'a cart cookie of a cart that is gone gives a fresh cart without an error',
    { tag: ['@desktop', '@mobile', '@priority-high', '@unverified'] },
    async ({ page, context }) => {
      await addProductToCart(page)
      const outdated = await outdateGuestCartCookie(context)

      await openRoute(page, ROUTES.cart)
      await expect(cartPage.emptyMessage(page)).toBeVisible()
      await expect(cartPage.loadError(page)).toHaveCount(0)

      await addProductToCart(page)
      await readCartLineNames(page, 1)
      await expect(cartPage.loadError(page)).toHaveCount(0)
      await expect
        .poll(() => readGuestCartCookie(context), {
          message: 'the cart cookie names the fresh cart',
        })
        .not.toBe(outdated)
    }
  )

  // The correlation ids are desktop only: the BFF's headers are the same on any device
  test(
    'a valid correlation id sent to the BFF comes back unchanged',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ request }) => {
      const sent = randomUUID()

      const { headers } = await bffResponse(request, BFF_ROUTES.csrfToken, {
        [CORRELATION_ID_HEADER]: sent,
      })

      expect(headers[CORRELATION_ID_HEADER]).toBe(sent)
    }
  )

  test(
    'a missing or invalid correlation id is replaced by a new one',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ request }) => {
      const invalid = 'not-a-uuid'

      const missing = await bffResponse(request, BFF_ROUTES.csrfToken)
      const replaced = await bffResponse(request, BFF_ROUTES.csrfToken, {
        [CORRELATION_ID_HEADER]: invalid,
      })

      const ids = [missing, replaced].map(
        ({ headers }) => headers[CORRELATION_ID_HEADER]
      )
      for (const id of ids) {
        expect(id, 'a generated correlation id').toMatch(UUID_V4)
      }
      expect(ids, 'each answer its own id').not.toContain(invalid)
      expect(new Set(ids).size, 'each answer its own id').toBe(2)
    }
  )

  test(
    'a BFF error answer carries a correlation id too',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ request }) => {
      const { status, headers } = await bffResponse(
        request,
        BFF_ROUTES.noSuchRoute
      )

      expect(status, 'an error answer').toBe(404)
      expect(headers[CORRELATION_ID_HEADER]).toMatch(UUID_V4)
    }
  )

  test(
    'browser code on the storefront reads the correlation id of a BFF answer',
    { tag: ['@desktop', '@priority-medium', '@unverified'] },
    async ({ page }) => {
      await openRoute(page, ROUTES.home)

      expect(
        await readCorrelationIdInBrowser(page, BFF_ROUTES.csrfToken)
      ).toMatch(UUID_V4)
    }
  )
})

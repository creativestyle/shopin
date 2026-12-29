/**
 * Checkout steps the BFF fails, forced through the fault proxy: an address that
 * is not saved, delivery and payment methods that do not load, and a step whose
 * server gets no answer about the cart, which shows checkout's error page. The
 * shopper reads a translated message without technical detail, keeps what was
 * entered, and goes on once the BFF answers.
 */

import type { Page } from '@playwright/test'
import { prepareCheckout } from '../support/checkout'
import { expect, SIGNS_IN, test } from '../support/fixtures'
import {
  atPath,
  cartPage,
  checkoutErrorPage,
  checkoutPages,
  errorToast,
  expectAddressFormHolds,
  expectNoTechnicalDetail,
  fillAddressForm,
  openRoute,
} from '../support/pages'
import {
  addressLines,
  BFF_ROUTES,
  OTHER_PAYMENT_METHOD,
  ROUTES,
  SECOND_ADDRESS,
  TEST_DATA,
  uniqueEmail,
} from '../support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

// The storefront server gives a cart read that gets no answer 20 s before it shows the error page
const UNANSWERED_READ_TIMEOUT = 60_000

// The storefront server reads the cart only with an access token, which a guest has from the platform's own sign-in
const NO_SERVER_READ =
  'the shop has no sign-in: its guests have no access token, so the browser reads the cart, and a failed read leads to the cart page'

test.describe('Checkout steps the BFF fails', { tag: '@checkout' }, () => {
  for (const { step, next, route } of [
    {
      step: 'billing',
      next: 'shipping',
      route: BFF_ROUTES.billingAddress,
    },
    {
      step: 'shipping',
      next: 'deliveryMethod',
      route: BFF_ROUTES.shippingAddress,
    },
  ] as const) {
    test(
      `a ${step} address that is not saved says so and keeps what was entered, and is saved once the BFF answers and the shopper continues`,
      { tag: TAGS },
      async ({ page, faults }) => {
        // The cart holds another address: a form filled from it again would show that one
        await prepareCheckout(page)
        await openRoute(page, ROUTES.checkoutStep(step))
        if (step === 'shipping') {
          await checkoutPages.sameAsBilling(page).uncheck()
        }
        const form = checkoutPages.activeStep(page, step)
        const email = uniqueEmail(`${step}-not-saved`)
        await fillAddressForm(form, email, SECOND_ADDRESS)
        await faults.fail(route, { method: 'PUT' })

        await checkoutPages.continueTo(page, step, next).click()

        await expect(errorToast.saveAddress(page, step)).toBeVisible()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep(step)))
        await expectAddressFormHolds(form, email, SECOND_ADDRESS)
        await expectNoTechnicalDetail(page, 500)

        await faults.reset()
        await checkoutPages.continueTo(page, step, next).click()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep(next)))
        for (const line of addressLines(SECOND_ADDRESS)) {
          await expect(
            checkoutPages.doneStepDetail(page, step, line)
          ).toBeVisible()
        }
      }
    )
  }

  for (const { step, next, methods, route, method, tags } of [
    {
      step: 'deliveryMethod',
      next: 'payment',
      methods: 'delivery methods',
      route: BFF_ROUTES.deliveryMethods,
      method: (page: Page) =>
        checkoutPages.deliveryMethod(page, TEST_DATA.deliveryMethod.option),
      tags: [],
    },
    {
      step: 'payment',
      next: 'review',
      methods: 'payment methods',
      route: BFF_ROUTES.paymentMethods,
      method: (page: Page) =>
        checkoutPages.paymentMethod(page, OTHER_PAYMENT_METHOD),
      // The mock psp's label
      tags: ['@mock-psp'],
    },
  ] as const) {
    test(
      `${methods} that do not load show their message, and are offered once the BFF answers and the shopper reloads`,
      { tag: [...TAGS, ...tags] },
      async ({ page, faults }) => {
        await prepareCheckout(page)
        await faults.fail(route, { method: 'GET' })

        await openRoute(page, ROUTES.checkoutStep(step))

        await expect(checkoutPages.methodsLoadError(page, step)).toBeVisible()
        await expect(method(page)).toHaveCount(0)
        await expect(checkoutPages.continueTo(page, step, next)).toHaveCount(0)
        await expectNoTechnicalDetail(page, 500)

        await faults.reset()
        await page.reload()
        await expect(method(page)).toBeVisible()
        await expect(checkoutPages.methodsLoadError(page, step)).toHaveCount(0)
        await checkoutPages.continueTo(page, step, next).click()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep(next)))
      }
    )
  }

  test(
    'a step whose server gets no answer about the cart shows the checkout error page, which links the cart, and its retry shows the step once the BFF answers',
    { tag: TAGS },
    async ({ page, faults }) => {
      test.skip(!SIGNS_IN, NO_SERVER_READ)
      test.setTimeout(UNANSWERED_READ_TIMEOUT)
      await prepareCheckout(page)
      await faults.hang(BFF_ROUTES.cart, { method: 'GET' })

      await page.goto(ROUTES.checkoutStep('review'))

      await expect(checkoutErrorPage.message(page)).toBeVisible()
      await expect(checkoutErrorPage.backToCart(page)).toHaveAttribute(
        'href',
        ROUTES.cart
      )
      await expect(checkoutPages.buyNow(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await checkoutErrorPage.retry(page).click()
      await expect(checkoutPages.buyNow(page)).toBeVisible()
      await expect(checkoutErrorPage.message(page)).toHaveCount(0)
      await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
    }
  )

  test(
    'a step whose cart the BFF fails leads to the cart, which says it could not be loaded, and shows its line once the BFF answers and the shopper reloads',
    { tag: TAGS },
    async ({ page, faults }) => {
      await prepareCheckout(page)
      await faults.fail(BFF_ROUTES.cart, { method: 'GET' })

      await page.goto(ROUTES.checkoutStep('review'))

      await expect(page).toHaveURL(atPath(ROUTES.cart))
      await expect(cartPage.loadError(page)).toBeVisible()
      await expect(cartPage.lines(page)).toHaveCount(0)
      await expectNoTechnicalDetail(page, 500)

      await faults.reset()
      await page.reload()
      await expect(cartPage.heading(page, 1)).toBeVisible()
      await expect(cartPage.lines(page)).toHaveCount(1)
      await expect(cartPage.loadError(page)).toHaveCount(0)
    }
  )
})

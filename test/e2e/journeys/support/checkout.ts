/**
 * Checkout preparation and walks: a product put in the cart from its page (also
 * in another session's browser), a guest walked to the review step and, for
 * tests that start inside checkout, every earlier step filled through the BFF.
 * Also a saved address and an earlier order of a signed-in customer, set up
 * through the BFF.
 */

import { expect, type BrowserContext, type Page } from '@playwright/test'
import type { PaymentReturnResponse } from '@core/contracts/cart/payment-method'
import type { OrderResponse } from '@core/contracts/order/order'
import { bffApi, listOrders, signInThroughBff } from './bff-api'
import {
  ALLOWS_ORDERS,
  PLACES_ORDER_TAG,
  SIGNS_IN,
  type Account,
} from './fixtures'
import {
  addToBasket,
  addToCartDialog,
  atPath,
  cartPage,
  checkoutPages,
  declineOnDemoPaymentPage,
  demoPaymentPage,
  expectAddressesKept,
  fillAddressForm,
  findProductUrl,
  openRoute,
  payOnDemoPaymentPage,
  pickOtherVariant,
  placeOrder,
  readCartLineNames,
  readOneLineSummary,
  summaryTotal,
} from './pages'
import {
  OTHER_PAYMENT_METHOD,
  PAYMENT_METHOD,
  ROUTES,
  TEST_DATA,
  uniqueEmail,
} from './test-data'

/** Adds a product from its product page: the one at `href`, or one of the test-data category. */
export async function addProductToCart(page: Page, href?: string) {
  await openRoute(page, href ?? (await findProductUrl(page)))
  await addToBasket(page)
}

/** Opens the cart from the add-to-cart sheet and goes on to checkout. */
export async function openCheckoutFromCart(page: Page) {
  await expect(addToCartDialog.dialog(page, 1)).toBeVisible()
  await addToCartDialog.goToCart(page).click()
  await expect(cartPage.heading(page, 1)).toBeVisible()
  await cartPage.checkout(page).click()
}

/** Adds the product at `href` in another session's browser and returns its cart line's name. */
export async function addCartLineIn(
  context: BrowserContext,
  href: string
): Promise<string> {
  const page = await context.newPage()
  await addProductToCart(page, href)
  const [name] = await readCartLineNames(page, 1)
  await page.close()
  return name
}

/** Fills an empty cart with two products: the test-data product with several variants, at another variant than its page shows and in two pieces, and one of the test-data category; returns the lines as the cart names them, and the variant picked. */
export async function fillCartWithVariantAndQuantity(page: Page): Promise<{
  lines: { name: string; quantity: number }[]
  pickedVariantId: string
}> {
  expect(
    ROUTES.multiVariantProductShown,
    'test data of a product with several variants'
  ).toBeTruthy()
  await openRoute(page, ROUTES.multiVariantProductShown ?? '')
  const pickedVariantId = await pickOtherVariant(page)
  await addToBasket(page, pickedVariantId)
  const [variantLine] = await readCartLineNames(page, 1)

  await addProductToCart(page)
  const otherLine = (await readCartLineNames(page, 2)).find(
    (name) => name !== variantLine
  )
  expect(otherLine, 'a second line under another name').toBeTruthy()

  await cartPage.increaseLineQuantity(page, variantLine, 2).click()
  await expect(cartPage.lineQuantity(page, variantLine)).toHaveValue('2')
  // The heading counts what the BFF answered, after the debounced update
  await expect(cartPage.heading(page, 3)).toBeVisible()
  return {
    lines: [
      { name: variantLine, quantity: 2 },
      { name: otherLine ?? '', quantity: 1 },
    ],
    pickedVariantId,
  }
}

/** Walks a guest from an empty cart to the review step with the test data and `paymentMethod`. */
export async function walkGuestCheckoutToReview(
  page: Page,
  { email, paymentMethod }: { email: string; paymentMethod: string }
) {
  await walkGuestCheckoutToPayment(page, { email })
  await choosePaymentMethodAndReview(page, paymentMethod)
}

/**
 * From checkout's entry to billing as a guest: in a shop with sign-in, by its
 * "order as guest" choice; in one without, checkout must have gone there itself.
 */
async function continueAsGuest(page: Page) {
  if (SIGNS_IN) {
    await checkoutPages.orderAsGuest(page).click()
  }
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('billing')))
}

/** Walks a guest from an empty cart to the payment step with the test data, the delivery method chosen. */
export async function walkGuestCheckoutToPayment(
  page: Page,
  { email }: { email: string }
) {
  await addProductToCart(page)
  await openCheckoutFromCart(page)
  await continueAsGuest(page)

  await fillAddressForm(checkoutPages.activeStep(page, 'billing'), email)
  await checkoutPages.continueTo(page, 'billing', 'shipping').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('shipping')))

  await shipToBillingAddressAndContinueToPayment(page)
}

/**
 * A guest's payment declined on the test payment page, then paid with another
 * method: walks to review with `PAYMENT_METHOD`, is declined, checks the payment
 * step kept the line, the total, the addresses and the delivery method, and pays
 * with `OTHER_PAYMENT_METHOD`. Ends on the order confirmation; returns the line
 * and total it ordered.
 */
export async function declineThenPayWithOtherMethod(page: Page, email: string) {
  await walkGuestCheckoutToReview(page, {
    email,
    paymentMethod: PAYMENT_METHOD,
  })
  const { itemName, total } = await readOneLineSummary(page)

  await placeOrder(page)
  await declineOnDemoPaymentPage(page)

  await expect(checkoutPages.paymentFailedMessage(page)).toBeVisible()
  await expect(checkoutPages.orderSummaryItems(page)).toHaveCount(1)
  await expect(checkoutPages.orderSummaryItems(page)).toHaveText(itemName)
  await expect(
    summaryTotal(checkoutPages.orderSummary(page), total)
  ).toBeVisible()
  await expectAddressesKept(page)
  await expect(
    checkoutPages.doneStepDetail(
      page,
      'deliveryMethod',
      TEST_DATA.deliveryMethod.option
    )
  ).toBeVisible()
  await expect(checkoutPages.paymentMethod(page, PAYMENT_METHOD)).toBeChecked()
  await choosePaymentMethodAndReview(page, OTHER_PAYMENT_METHOD)
  await expect(
    checkoutPages.doneStepDetail(page, 'payment', OTHER_PAYMENT_METHOD)
  ).toBeVisible()
  await expect(checkoutPages.orderSummaryItems(page)).toHaveText(itemName)
  await expectAddressesKept(page)

  await placeOrder(page)
  await payOnDemoPaymentPage(page)
  return { itemName, total }
}

/** On the shipping step: keeps "same as billing", then the test-data delivery method and `paymentMethod`, on to the review step. */
export async function shipToBillingAddressAndReview(
  page: Page,
  paymentMethod: string
) {
  await shipToBillingAddressAndContinueToPayment(page)
  await choosePaymentMethodAndReview(page, paymentMethod)
}

/** On the shipping step: keeps "same as billing", then the test-data delivery method, on to the payment step. */
async function shipToBillingAddressAndContinueToPayment(page: Page) {
  await expect(checkoutPages.sameAsBilling(page)).toBeChecked()
  await checkoutPages.continueTo(page, 'shipping', 'deliveryMethod').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('deliveryMethod')))

  const { deliveryMethod } = TEST_DATA
  await checkoutPages.deliveryMethod(page, deliveryMethod.option).click()
  await expect(
    checkoutPages.deliveryMethod(page, deliveryMethod.option)
  ).toBeChecked()
  await checkoutPages.continueTo(page, 'deliveryMethod', 'payment').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('payment')))
}

/** On the payment step: picks `paymentMethod` and continues to the review step. */
export async function choosePaymentMethodAndReview(
  page: Page,
  paymentMethod: string
) {
  await checkoutPages.paymentMethod(page, paymentMethod).click()
  await expect(checkoutPages.paymentMethod(page, paymentMethod)).toBeChecked()
  await checkoutPages.continueTo(page, 'payment', 'review').click()
  await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
}

/** Signs the page's guest session in as `account` and lists its orders, the guest's included. */
export async function ordersAfterSignIn(page: Page, account: Account) {
  const api = bffApi(page.context().request)
  await signInThroughBff(api, account)
  return listOrders(api)
}

/** The test-data address with `email`, as the BFF takes it. */
function testDataAddress(email: string) {
  const { countryCode, ...address } = TEST_DATA.address
  return { ...address, country: countryCode, email }
}

/** Saves the test-data address with `email` to the signed-in customer's address book; `asDefault` makes it the default billing and shipping address. */
export async function saveAddress(
  page: Page,
  email: string,
  { asDefault = false } = {}
) {
  await bffApi(page.context().request).post('customer/me/addresses', {
    ...testDataAddress(email),
    isDefaultBilling: asDefault,
    isDefaultShipping: asDefault,
  })
}

/** A cart with a product and every checkout step completed, ready for review; `keepCart` checks out the cart's own lines instead. */
export async function prepareCheckout(page: Page, { keepCart = false } = {}) {
  if (!keepCart) {
    await addProductToCart(page)
  }
  const api = bffApi(page.context().request)
  const fullAddress = testDataAddress(uniqueEmail('checkout'))
  await api.put('cart/billing-address', fullAddress)
  await api.put('cart/shipping-address', fullAddress)

  const { shippingMethods } = await api.get<{
    shippingMethods: { id: string; isDefault?: boolean }[]
  }>('cart/shipping-methods')
  const shipping =
    shippingMethods.find((method) => method.isDefault) ?? shippingMethods[0]
  await api.put('cart/shipping-method', { shippingMethodId: shipping.id })

  const { paymentMethods } = await api.get<{
    paymentMethods: {
      id: string
      name: string
      provider: string
      isDefault?: boolean
    }[]
  }>('payment/methods')
  const payment =
    paymentMethods.find((method) => method.isDefault) ?? paymentMethods[0]
  await api.put('payment/method', {
    paymentMethodId: payment.id,
    provider: payment.provider,
    paymentMethodName: payment.name,
  })
}

/** Throws on a deployed stack without E2E_ALLOW_ORDERS=1, where the fixtures skip every test tagged `@places-order`. */
function refuseOrderUnlessAllowed() {
  if (!ALLOWS_ORDERS) {
    throw new Error(
      `a deployed stack takes no test orders unless E2E_ALLOW_ORDERS=1: tag this test ${PLACES_ORDER_TAG}`
    )
  }
}

/** A prepared checkout placed from the review step: the shopper is on the payment integration's page. */
export async function placeOrderToPaymentPage(page: Page) {
  await prepareCheckout(page)
  await openRoute(page, ROUTES.checkoutStep('review'))
  await checkoutPages.acceptTerms(page).check()
  await checkoutPages.buyNow(page).click()
  await expect(demoPaymentPage.heading(page)).toBeVisible()
}

/** Starts the payment of the session's prepared cart on the mock payment provider, through the BFF; returns its id. */
export async function startPaymentThroughBff(page: Page): Promise<string> {
  const { paymentLink } = await bffApi(page.context().request).post<{
    paymentLink: string
  }>('payment/initiate', {})
  // The mock provider's page is /demo/payment/<payment id>
  return new URL(paymentLink).pathname.split('/').pop() ?? ''
}

/** Places an order of one product through the BFF, paid on the mock payment provider; returns its number. `keepCart` orders the cart's own lines instead. */
export async function placeOrderThroughBff(
  page: Page,
  { keepCart = false } = {}
): Promise<string> {
  refuseOrderUnlessAllowed()
  await prepareCheckout(page, { keepCart })
  const paymentId = await startPaymentThroughBff(page)
  const api = bffApi(page.context().request)
  // The mock provider's pay link returns with result=paid
  const { status, orderId } = await api.post<PaymentReturnResponse>(
    'payment/return',
    { paymentId, params: { result: 'paid' } }
  )
  expect(status, 'payment return').toBe('paid')
  const { orderNumber } = await api.get<OrderResponse>(`order/${orderId}`)
  return orderNumber
}

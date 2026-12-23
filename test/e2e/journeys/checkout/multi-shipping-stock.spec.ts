/**
 * Several delivery addresses and stock at checkout: a cart split over two
 * addresses, each with its own delivery method, confirmed per address and later
 * delivered per address; and two shoppers wanting the last unit of a product,
 * where the second is told which line is short and keeps the rest.
 */

import { bffApi, deliverMockOrder, shipMockOrder } from '../support/bff-api'
import {
  addProductToCart,
  orderAsGuestToShipping,
  choosePaymentMethodAndReview,
  placeOrderThroughBff,
  placeSplitOrderThroughBff,
  prepareCheckout,
  setProductStock,
  shipToTwoAddressesAndContinueToPayment,
} from '../support/checkout'
import { expect, freshAccountTest, test } from '../support/fixtures'
import {
  atPath,
  cartPage,
  checkoutPages,
  expectAddressesKept,
  expectDeliveryTo,
  expectReturnRequested,
  expectSplitAddressConfirmed,
  openRoute,
  orderCompletePage,
  payOnDemoPaymentPage,
  placeOrder,
  productPage,
  readCartLineNames,
  removeCartLine,
  requestReturn,
} from '../support/pages'
import {
  PAYMENT_METHOD,
  ROUTES,
  SECOND_ADDRESS,
  TEST_DATA,
  uniqueEmail,
} from '../support/test-data'

test.describe(
  'Several delivery addresses and stock at checkout',
  { tag: ['@checkout', '@mock-psp'] },
  () => {
    test(
      'guest sends 2 pieces to one address and 1 to another, each by its own delivery method, and the confirmation shows which go where',
      {
        tag: ['@desktop', '@priority-high', '@places-order', '@unverified'],
      },
      async ({ page }) => {
        const email = uniqueEmail('split-shipping')
        await addProductToCart(page)
        const [line] = await readCartLineNames(page, 1)
        for (const quantity of [2, 3]) {
          await cartPage.increaseLineQuantity(page, line, quantity).click()
          await expect(cartPage.lineQuantity(page, line)).toHaveValue(
            String(quantity)
          )
        }
        await expect(cartPage.heading(page, 3)).toBeVisible()
        await cartPage.checkout(page).click()
        await orderAsGuestToShipping(page, { email })

        const itemName = await shipToTwoAddressesAndContinueToPayment(page, {
          email,
          quantities: [2, 1],
        })
        await choosePaymentMethodAndReview(page, PAYMENT_METHOD)
        await placeOrder(page)
        await payOnDemoPaymentPage(page)

        await expect(orderCompletePage.heading(page)).toBeVisible()
        const { deliveryMethod, otherDeliveryMethod = deliveryMethod } =
          TEST_DATA
        await expectSplitAddressConfirmed(page, 1, {
          address: TEST_DATA.address,
          deliveryMethod: deliveryMethod.name,
          itemName,
          quantity: 2,
        })
        await expectSplitAddressConfirmed(page, 2, {
          address: SECOND_ADDRESS,
          deliveryMethod: otherDeliveryMethod.name,
          itemName,
          quantity: 1,
        })
      }
    )

    freshAccountTest(
      'customer finds each address’s delivery under it with a tracking link once shipped, and returns every piece, the one sent to the second address included, once delivered',
      {
        tag: [
          '@desktop',
          '@priority-medium',
          '@mock-only',
          '@places-order',
          '@sign-in',
          '@unverified',
        ],
      },
      async ({ page }) => {
        const order = await placeSplitOrderThroughBff(page, [2, 1])
        const itemName = order.lineItems[0].name
        const api = bffApi(page.context().request)

        await shipMockOrder(api, order.id)
        await openRoute(page, ROUTES.accountOrder(order.id))
        await expectDeliveryTo(page, TEST_DATA.address, {
          itemName,
          quantity: 2,
        })
        await expectDeliveryTo(page, SECOND_ADDRESS, { itemName, quantity: 1 })

        await deliverMockOrder(api, order.id)
        await openRoute(page, ROUTES.accountOrder(order.id))
        // All 3: the third piece can go back only if the second address's delivery counts
        await requestReturn(page, itemName, 3)
        await expectReturnRequested(page, itemName, 3)
      }
    )

    test(
      'two shoppers hold the last unit: the first orders it, the second is told the line is short, removes it keeping cart and checkout, and the product page shows it sold out',
      {
        tag: [
          '@desktop',
          '@priority-high',
          '@mock-only',
          '@places-order',
          '@unverified',
        ],
      },
      async ({ page, otherDeviceContext }) => {
        test.skip(
          !ROUTES.lastUnitProduct,
          'the test data names no product whose stock the run may set'
        )
        const lastUnitProduct = ROUTES.lastUnitProduct ?? ''
        await setProductStock(page, TEST_DATA.lastUnitProductPath ?? '', 1)

        const first = await otherDeviceContext.newPage()
        await addProductToCart(first, lastUnitProduct)
        await addProductToCart(page, lastUnitProduct)
        const [lastUnit] = await readCartLineNames(page, 1)
        await addProductToCart(page)
        const kept = (await readCartLineNames(page, 2)).find(
          (name) => name !== lastUnit
        )
        await prepareCheckout(page, { keepCart: true })
        await openRoute(page, ROUTES.checkoutStep('review'))

        await placeOrderThroughBff(first, { keepCart: true })
        await placeOrder(page)
        await expect(
          checkoutPages.quantityAboveStockMessage(page, lastUnit)
        ).toBeVisible()
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))

        await openRoute(page, ROUTES.cart)
        await removeCartLine(page, lastUnit)
        await expect(cartPage.lines(page)).toHaveCount(1)
        await openRoute(page, ROUTES.checkoutStep('review'))
        // Still on review: a lost delivery or payment method would send the shopper back to its step
        await expect(page).toHaveURL(atPath(ROUTES.checkoutStep('review')))
        await expect(checkoutPages.buyNow(page)).toBeVisible()
        await expectAddressesKept(page)
        await expect(checkoutPages.orderSummaryItems(page)).toHaveText([
          kept ?? '',
        ])

        await openRoute(page, lastUnitProduct)
        await expect(productPage.productSoldOutMessage(page)).toBeVisible()
      }
    )
  }
)

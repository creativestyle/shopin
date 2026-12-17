import type { CartResponse } from '@core/contracts/cart/cart'
import { splitShippingPrice } from '@core/contracts/cart/shipping-split'

type Discounted = Pick<
  CartResponse,
  'discountAmount' | 'discountOnTotal' | 'shippingInfo' | 'shippingSplit'
>

/** The discount split by what it reduces: the items, shipping, the cart total. */
export function summaryDiscounts({
  discountAmount,
  discountOnTotal,
  shippingInfo,
  shippingSplit,
}: Discounted) {
  // A split cart's shipping: every address's method once
  const shipping = shippingSplit?.length
    ? splitShippingPrice({ shippingSplit })
    : shippingInfo?.price
  const shippingPrice = shipping?.regularPriceInCents
  const discountedShipping = shipping?.discountedPriceInCents
  const shippingReduced =
    shippingPrice !== undefined &&
    discountedShipping !== undefined &&
    discountedShipping < shippingPrice
  const onTotal = Math.max(0, discountOnTotal?.regularPriceInCents ?? 0)
  const items =
    (discountAmount?.regularPriceInCents ?? 0) -
    onTotal -
    (shippingReduced ? shippingPrice - discountedShipping : 0)

  return {
    items: Math.max(0, items),
    onTotal,
    shipping: shippingReduced
      ? { price: discountedShipping, originalPrice: shippingPrice }
      : shippingPrice === undefined
        ? undefined
        : { price: shippingPrice },
  }
}

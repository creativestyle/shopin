import type { CartResponse } from '@core/contracts/cart/cart'

type Discounted = Pick<
  CartResponse,
  'discountAmount' | 'discountOnTotal' | 'shippingInfo'
>

/** The discount split by what it reduces: the items, shipping, the cart total. */
export function summaryDiscounts({
  discountAmount,
  discountOnTotal,
  shippingInfo,
}: Discounted) {
  const shippingPrice = shippingInfo?.price.regularPriceInCents
  const discountedShipping = shippingInfo?.discountedPrice?.regularPriceInCents
  const shippingReduced =
    shippingPrice !== undefined &&
    discountedShipping !== undefined &&
    discountedShipping < shippingPrice
  const onTotal = discountOnTotal?.regularPriceInCents ?? 0
  const items =
    (discountAmount?.regularPriceInCents ?? 0) -
    onTotal -
    (shippingReduced ? shippingPrice - discountedShipping : 0)

  return {
    items: Math.max(0, items),
    onTotal: Math.max(0, onTotal),
    shipping: shippingReduced
      ? { price: discountedShipping, originalPrice: shippingPrice }
      : shippingPrice === undefined
        ? undefined
        : { price: shippingPrice },
  }
}

import type {
  CartResponse,
  ShippingAddressResponse,
  SplitShippingResponse,
} from '@core/contracts/cart/cart'
import { AddressBaseSchema } from '@core/contracts/address/address-base'
import { SHIPPING_METHOD_DELIVERY_TIME_FIELD } from '../schemas/shipping-method-custom'
import { getLocalizedString } from '../helpers/get-localized-string'
import { createBasicPrice } from '../helpers/create-basic-price'
import type {
  AddressApiResponse,
  CartApiResponse,
  DiscountedPortionApiResponse,
  TypedMoneyApiResponse,
} from '../schemas/cart'

/** The key of a `Multiple` cart's one address and method while it ships to one address only. */
export const SINGLE_SHIPPING_KEY = '_single'

type ShippingInfoApiResponse = CartApiResponse['shippingInfo']

function mapShippingAddress(
  address: AddressApiResponse | undefined
): ShippingAddressResponse | undefined {
  if (!address) {
    return undefined
  }
  // isDefaultShipping, isDefaultBilling and the address key are not in the contract, so they are dropped
  const result = AddressBaseSchema.safeParse(address)
  return result.success ? result.data : undefined
}

/** Only with a shipping method, so the id is known. */
function mapShippingInfo(
  shippingInfo: ShippingInfoApiResponse,
  language: string
): CartResponse['shippingInfo'] {
  if (!shippingInfo || !shippingInfo.shippingMethod) {
    return undefined
  }

  return {
    shippingMethodId: shippingInfo.shippingMethod.id,
    shippingMethodName: shippingInfo.shippingMethodName,
    deliveryTime: getLocalizedString(
      shippingInfo.shippingMethod.obj?.custom?.fields?.[
        SHIPPING_METHOD_DELIVERY_TIME_FIELD
      ],
      language
    ),
    price: createBasicPrice(shippingInfo.price.centAmount, {
      currency: shippingInfo.price.currencyCode,
      fractionDigits: shippingInfo.price.fractionDigits,
      discountedPriceInCents: shippingInfo.discountedPrice?.value.centAmount,
    })!,
  }
}

/** Shipping saving from a cart discount; the shipping row keeps showing the full price. */
function shippingDiscount(shippingInfo: ShippingInfoApiResponse): number {
  if (!shippingInfo?.discountedPrice) {
    return 0
  }
  return Math.max(
    0,
    shippingInfo.price.centAmount -
      shippingInfo.discountedPrice.value.centAmount
  )
}

/** The cart's shipping saving: its one method's, or every method's of a `Multiple` cart. */
export function calculateShippingDiscount(cart: CartApiResponse): number {
  return (
    shippingDiscount(cart.shippingInfo) +
    (cart.shipping ?? []).reduce(
      (sum, { shippingInfo }) => sum + shippingDiscount(shippingInfo),
      0
    )
  )
}

/** A unit amount times the quantity, in cents. A highPrecision one is rounded once, for all units, as commercetools does. */
export function centsFor(
  unitAmount: TypedMoneyApiResponse,
  quantity: number,
  { totalPrice, priceRoundingMode = 'HalfEven' }: CartApiResponse
): number {
  if (unitAmount.preciseAmount === undefined) {
    return unitAmount.centAmount * quantity
  }
  // BigInt: the product can pass the largest safe integer
  const precise = BigInt(unitAmount.preciseAmount) * BigInt(quantity)
  // totalPrice is always centPrecision
  const unit =
    10n ** BigInt(unitAmount.fractionDigits - totalPrice.fractionDigits)
  const cents = precise / unit
  const twiceRest = (precise % unit) * 2n
  const halfUp =
    priceRoundingMode === 'HalfUp' ||
    (priceRoundingMode === 'HalfEven' && cents % 2n === 1n)
  const up = twiceRest > unit || (twiceRest === unit && halfUp)
  return Number(up ? cents + 1n : cents)
}

export const discountPortion = (
  { discount, discountedAmount }: DiscountedPortionApiResponse,
  cart: CartApiResponse,
  quantity = 1
) => ({ discount, cents: centsFor(discountedAmount, quantity, cart) })

/** The discounts on the cart's shipping: its one method's, or every method's of a `Multiple` cart. */
export const shippingPortions = (cart: CartApiResponse) =>
  [cart, ...(cart.shipping ?? [])]
    .flatMap((s) => s.shippingInfo?.discountedPrice?.includedDiscounts ?? [])
    .map((d) => discountPortion(d, cart))

/** Addresses by key: a method's own address wins over the item address of the same key. */
function addressesByKey(cart: CartApiResponse) {
  const byKey = new Map<string, AddressApiResponse>()
  for (const address of cart.itemShippingAddresses ?? []) {
    if (address.key) {
      byKey.set(address.key, address)
    }
  }
  for (const { shippingKey, shippingAddress } of cart.shipping ?? []) {
    byKey.set(shippingKey, shippingAddress)
  }
  return byKey
}

/** The quantities of each line sent to the address of `key`. */
function linesTo(cart: CartApiResponse, key: string) {
  return (cart.lineItems ?? []).flatMap(({ id, shippingDetails }) => {
    const quantity = (shippingDetails?.targets ?? [])
      .filter(({ addressKey }) => addressKey === key)
      .reduce((sum, target) => sum + target.quantity, 0)
    return quantity > 0 ? [{ lineItemId: id, quantity }] : []
  })
}

/**
 * The cart's shipping in contract terms. A `Single` cart: its address and method. A `Multiple` cart: its `_single`
 * address and method while it ships to one address, else its split; the split's first address stands for the cart's.
 */
export function mapCartShipping(
  cart: CartApiResponse,
  language: string
): Pick<
  CartResponse,
  'shippingAddress' | 'shippingInfo' | 'splittable' | 'shippingSplit'
> {
  if (cart.shippingMode !== 'Multiple') {
    return {
      shippingAddress: mapShippingAddress(cart.shippingAddress),
      shippingInfo: mapShippingInfo(cart.shippingInfo, language),
    }
  }
  const addresses = addressesByKey(cart)
  const methods = new Map(
    (cart.shipping ?? []).map(({ shippingKey, shippingInfo }) => [
      shippingKey,
      shippingInfo,
    ])
  )
  const split = [...addresses].flatMap(
    ([key, address]): SplitShippingResponse[] => {
      const mapped = mapShippingAddress(address)
      return key === SINGLE_SHIPPING_KEY || !mapped
        ? []
        : [
            {
              key,
              address: mapped,
              shippingInfo: mapShippingInfo(methods.get(key), language),
              lines: linesTo(cart, key),
            },
          ]
    }
  )
  if (split.length > 0) {
    return {
      splittable: true,
      shippingAddress: split[0]?.address,
      shippingInfo: undefined,
      shippingSplit: split,
    }
  }
  return {
    splittable: true,
    shippingAddress: mapShippingAddress(addresses.get(SINGLE_SHIPPING_KEY)),
    shippingInfo: mapShippingInfo(methods.get(SINGLE_SHIPPING_KEY), language),
  }
}

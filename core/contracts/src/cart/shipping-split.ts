import type {
  CartResponse,
  SplitShippingLine,
  SplitShippingRequest,
} from './cart'

type SplitCart = Pick<CartResponse, 'lineItems' | 'shippingSplit'>

/** Quantity per line sent to the addresses, by line id. */
function assignedByLine(
  shipping: readonly { lines: readonly SplitShippingLine[] }[]
): Map<string, number> {
  const assigned = new Map<string, number>()
  for (const { lines } of shipping) {
    for (const { lineItemId, quantity } of lines) {
      assigned.set(lineItemId, (assigned.get(lineItemId) ?? 0) + quantity)
    }
  }
  return assigned
}

/** The lines of a split cart whose quantity is not fully sent to its addresses, with what is left; none when not split. */
export function unassignedQuantities(cart: SplitCart): SplitShippingLine[] {
  if (!cart.shippingSplit?.length) {
    return []
  }
  const assigned = assignedByLine(cart.shippingSplit)
  return cart.lineItems.flatMap(({ id, quantity }) => {
    const left = quantity - (assigned.get(id) ?? 0)
    return left > 0 ? [{ lineItemId: id, quantity: left }] : []
  })
}

/** The keys of a split cart's addresses that have no delivery method yet. */
export function addressesWithoutShippingMethod(cart: SplitCart): string[] {
  return (cart.shippingSplit ?? [])
    .filter(({ shippingInfo }) => !shippingInfo)
    .map(({ key }) => key)
}

/** The keys of a split cart's addresses that receive no items, e.g. after their line was lowered or removed. */
export function addressesWithoutItems(cart: SplitCart): string[] {
  return (cart.shippingSplit ?? [])
    .filter(({ lines }) => !lines.some(({ quantity }) => quantity > 0))
    .map(({ key }) => key)
}

/** A split cart's shipping: each address's method once, its discounted share too; none while an address has no method. */
export function splitShippingPrice(
  cart: Pick<CartResponse, 'shippingSplit'>
): NonNullable<CartResponse['shippingInfo']>['price'] | undefined {
  const prices = (cart.shippingSplit ?? []).map((s) => s.shippingInfo?.price)
  const [first] = prices
  if (!first || prices.some((price) => !price)) {
    return undefined
  }
  const sum = (cents: (price: (typeof prices)[number]) => number) =>
    prices.reduce((total, price) => total + cents(price), 0)
  const rest = { ...first }
  delete rest.discountedPriceInCents
  const discounted = prices.some(
    (price) => price?.discountedPriceInCents !== undefined
  )
  return {
    ...rest,
    regularPriceInCents: sum((price) => price?.regularPriceInCents ?? 0),
    ...(discounted && {
      discountedPriceInCents: sum(
        (price) =>
          price?.discountedPriceInCents ?? price?.regularPriceInCents ?? 0
      ),
    }),
  }
}

/** Whether a split names a line the cart does not hold, or more of one than it holds. */
export function isOverAssigned(
  cart: { lineItems?: readonly { id: string; quantity: number }[] },
  shipping: readonly Pick<SplitShippingRequest, 'lines'>[]
): boolean {
  const quantities = new Map(
    (cart.lineItems ?? []).map((l) => [l.id, l.quantity])
  )
  return [...assignedByLine(shipping)].some(
    ([lineItemId, quantity]) => quantity > (quantities.get(lineItemId) ?? 0)
  )
}

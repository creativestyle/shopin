import type { SplitShippingLine } from '@core/contracts/cart/cart'
import type { AddressApiResponse, CartApiResponse } from '../schemas/cart'
import type {
  CartUpdateAction,
  ShopCartUpdateAction,
} from '../schemas/cart-update-action'
import { SINGLE_SHIPPING_KEY } from '../mappers/cart-shipping'

type Address = Omit<AddressApiResponse, 'key'> & { country: string }

/** One address of a `Multiple` cart as it should be: lines are sent there only once it has a method. */
export interface ShippingEntry {
  key: string
  address: Address
  shippingMethodId?: string
  lines: SplitShippingLine[]
}

function toAddress(address: AddressApiResponse): Address {
  const copy = { ...address, country: address.country ?? '' }
  delete copy.key
  return copy
}

/** The cart's addresses, methods and line quantities as entries, in the order its addresses were added. */
export function currentEntries(cart: CartApiResponse): ShippingEntry[] {
  const methods = new Map(
    (cart.shipping ?? []).map((s) => [s.shippingKey, s] as const)
  )
  const keys = [
    ...(cart.itemShippingAddresses ?? []).flatMap((a) =>
      a.key ? [a.key] : []
    ),
    ...methods.keys(),
  ].filter((key, index, all) => all.indexOf(key) === index)
  return keys.flatMap((key) => {
    const method = methods.get(key)
    const address =
      method?.shippingAddress ??
      cart.itemShippingAddresses?.find((a) => a.key === key)
    if (!address) {
      return []
    }
    return [
      {
        key,
        address: toAddress(address),
        shippingMethodId: method?.shippingInfo?.shippingMethod?.id,
        lines: (cart.lineItems ?? []).flatMap(({ id, shippingDetails }) => {
          const quantity = (shippingDetails?.targets ?? [])
            .filter(({ addressKey }) => addressKey === key)
            .reduce((sum, t) => sum + t.quantity, 0)
          return quantity > 0 ? [{ lineItemId: id, quantity }] : []
        }),
      },
    ]
  })
}

/**
 * The update that turns the cart's shipping into `entries`: every target, method and address is removed, then the
 * entries are added. An entry without a method keeps only its address: commercetools sends no quantity to an address
 * without one.
 */
export function rebuildShipping(
  cart: CartApiResponse,
  entries: readonly ShippingEntry[]
): ShopCartUpdateAction[] {
  const targets = new Map<
    string,
    { addressKey: string; quantity: number; shippingMethodKey: string }[]
  >()
  for (const { key, shippingMethodId, lines } of entries) {
    for (const { lineItemId, quantity } of shippingMethodId ? lines : []) {
      targets.set(lineItemId, [
        ...(targets.get(lineItemId) ?? []),
        { addressKey: key, quantity, shippingMethodKey: key },
      ])
    }
  }
  return [
    ...(cart.lineItems ?? [])
      .filter(({ shippingDetails }) => shippingDetails?.targets.length)
      .map(
        ({ id }): CartUpdateAction => ({
          action: 'setLineItemShippingDetails',
          lineItemId: id,
        })
      ),
    ...(cart.shipping ?? []).map(
      ({ shippingKey }): ShopCartUpdateAction => ({
        action: 'removeShippingMethod',
        shippingKey,
      })
    ),
    ...(cart.itemShippingAddresses ?? []).flatMap(
      ({ key }): CartUpdateAction[] =>
        key ? [{ action: 'removeItemShippingAddress', addressKey: key }] : []
    ),
    ...entries.map(
      ({ key, address }): CartUpdateAction => ({
        action: 'addItemShippingAddress',
        address: { ...address, key },
      })
    ),
    ...entries.flatMap(
      ({ key, address, shippingMethodId }): ShopCartUpdateAction[] =>
        shippingMethodId
          ? [
              {
                action: 'addShippingMethod',
                shippingKey: key,
                shippingMethod: {
                  typeId: 'shipping-method',
                  id: shippingMethodId,
                },
                shippingAddress: { ...address, key },
              },
            ]
          : []
    ),
    ...[...targets].map(
      ([lineItemId, lineTargets]): CartUpdateAction => ({
        action: 'setLineItemShippingDetails',
        lineItemId,
        shippingDetails: { targets: lineTargets },
      })
    ),
  ]
}

/** The cart's one address while it ships to one address, if it has one. */
export function singleEntry(cart: CartApiResponse): ShippingEntry | undefined {
  return currentEntries(cart).find(({ key }) => key === SINGLE_SHIPPING_KEY)
}

/**
 * The line targets that keep a `Multiple` cart's quantities sent after its lines changed: on one address with a
 * method, every line in full; on a split, a lowered line no more than it has, the last addresses giving up first (a
 * raised one stays partly unsent until the shopper splits again). Empty when no line needs other targets.
 */
export function retargetLines(cart: CartApiResponse): CartUpdateAction[] {
  if (cart.shippingMode !== 'Multiple') {
    return []
  }
  const entries = currentEntries(cart)
  const single = entries.find(({ key }) => key === SINGLE_SHIPPING_KEY)
  const split = !single && entries.length > 0
  // commercetools lists a line's targets by address key: fitted in the order the addresses were added instead
  const position = new Map(entries.map(({ key }, index) => [key, index]))
  const byPosition = <T extends { addressKey: string }>(targets: T[]) =>
    [...targets].sort(
      (a, b) =>
        (position.get(a.addressKey) ?? Infinity) -
        (position.get(b.addressKey) ?? Infinity)
    )
  return (cart.lineItems ?? []).flatMap(
    ({ id, quantity, shippingDetails }): CartUpdateAction[] => {
      const current = byPosition(shippingDetails?.targets ?? [])
      let wanted = current
      if (single?.shippingMethodId) {
        wanted = [
          {
            addressKey: SINGLE_SHIPPING_KEY,
            quantity,
            shippingMethodKey: SINGLE_SHIPPING_KEY,
          },
        ]
      } else if (split) {
        let left = quantity
        wanted = current.flatMap((t) => {
          const kept = Math.min(t.quantity, left)
          left -= kept
          return kept > 0 ? [{ ...t, quantity: kept }] : []
        })
      }
      return JSON.stringify(wanted) === JSON.stringify(current)
        ? []
        : [
            {
              action: 'setLineItemShippingDetails',
              lineItemId: id,
              ...(wanted.length > 0 && {
                shippingDetails: { targets: wanted },
              }),
            },
          ]
    }
  )
}

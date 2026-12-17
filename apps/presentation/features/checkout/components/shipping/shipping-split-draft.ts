import {
  SetShippingAddressRequestSchema,
  type CartResponse,
  type LineItemResponse,
  type SetShippingSplitRequest,
} from '@core/contracts/cart/cart'
import type { AddressBase } from '@core/contracts/address/address-base'

/** One address of the split the shopper is editing: quantities by line id. */
export interface SplitDraftEntry {
  key: string
  address?: AddressBase
  quantities: Readonly<Record<string, number>>
}

export type SplitDraftProblem =
  | { kind: 'noAddress'; number: number }
  | { kind: 'incompleteAddress'; number: number }
  | { kind: 'noItems'; number: number }
  | { kind: 'unassigned'; lineItemId: string; count: number }
  | { kind: 'overAssigned'; lineItemId: string }

/** A key no entry has yet: `address-<n>`. */
export function nextDraftKey(entries: readonly SplitDraftEntry[]): string {
  const taken = new Set(entries.map(({ key }) => key))
  let n = entries.length + 1
  while (taken.has(`address-${n}`)) {
    n += 1
  }
  return `address-${n}`
}

/**
 * The cart's split, or two addresses: the cart's own (else its billing address, when the store ships there) with every
 * item, and an empty one.
 */
export function initialDraft(
  cart: CartResponse,
  shippingCountries: readonly string[]
): SplitDraftEntry[] {
  if (cart.shippingSplit?.length) {
    return cart.shippingSplit.map(({ key, address, lines }) => ({
      key,
      address,
      quantities: Object.fromEntries(
        lines.map(({ lineItemId, quantity }) => [lineItemId, quantity])
      ),
    }))
  }
  return [
    {
      key: 'address-1',
      address:
        cart.shippingAddress ??
        (cart.billingAddress?.country &&
        shippingCountries.includes(cart.billingAddress.country)
          ? cart.billingAddress
          : undefined),
      quantities: Object.fromEntries(
        cart.lineItems.map(({ id, quantity }) => [id, quantity])
      ),
    },
    { key: 'address-2', quantities: {} },
  ]
}

/** What keeps the draft from being sent: an address missing or without items, a line not fully or over assigned. */
export function draftProblems(
  entries: readonly SplitDraftEntry[],
  lineItems: readonly Pick<LineItemResponse, 'id' | 'quantity'>[]
): SplitDraftProblem[] {
  const perEntry = entries.flatMap(
    ({ address, quantities }, index): SplitDraftProblem[] => {
      const number = index + 1
      const hasItems = lineItems.some(({ id }) => (quantities[id] ?? 0) > 0)
      // A saved address may lack what a shipping address needs (an e-mail)
      const addressProblem = !address
        ? [{ kind: 'noAddress' as const, number }]
        : SetShippingAddressRequestSchema.safeParse(address).success
          ? []
          : [{ kind: 'incompleteAddress' as const, number }]
      return [
        ...addressProblem,
        ...(hasItems ? [] : [{ kind: 'noItems' as const, number }]),
      ]
    }
  )
  const perLine = lineItems.flatMap(({ id, quantity }): SplitDraftProblem[] => {
    const assigned = assignedQuantity(entries, id)
    if (assigned > quantity) {
      return [{ kind: 'overAssigned', lineItemId: id }]
    }
    return assigned < quantity
      ? [{ kind: 'unassigned', lineItemId: id, count: quantity - assigned }]
      : []
  })
  return [...perEntry, ...perLine]
}

export function assignedQuantity(
  entries: readonly SplitDraftEntry[],
  lineItemId: string
): number {
  return entries.reduce(
    (sum, { quantities }) => sum + (quantities[lineItemId] ?? 0),
    0
  )
}

/** The request for a draft without problems; the lines an address takes none of are left out. */
export function toSplitRequest(
  entries: readonly SplitDraftEntry[]
): SetShippingSplitRequest {
  return {
    shipping: entries.map(({ key, address, quantities }) => ({
      key,
      address: SetShippingAddressRequestSchema.parse(address),
      lines: Object.entries(quantities)
        .filter(([, quantity]) => quantity > 0)
        .map(([lineItemId, quantity]) => ({ lineItemId, quantity })),
    })),
  }
}

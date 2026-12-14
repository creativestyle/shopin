/** A cart line as the guest-cart rule sees it: the same product and variant is the same line. */
export interface MergeableLine {
  productId: string
  variantId?: string
  quantity: number
}

/** What the account cart takes from the guest cart: lines to add, and existing lines raised to a new quantity. */
export interface GuestCartMerge<A, G> {
  add: G[]
  raise: { line: A; quantity: number }[]
}

const lineKey = ({ productId, variantId }: MergeableLine) =>
  `${productId}|${variantId ?? ''}`

/**
 * The project's one rule for a guest's cart at sign-in, every commerce integration follows it: the guest's lines join
 * the account's active cart of the same currency (with none, the guest cart becomes it), and a line both carts hold
 * keeps the higher of its two quantities, so a line the account already holds is never counted twice.
 */
export function mergeGuestCart<
  A extends MergeableLine,
  G extends MergeableLine,
>(account: readonly A[], guest: readonly G[]): GuestCartMerge<A, G> {
  const accountLines = new Map(account.map((line) => [lineKey(line), line]))
  const added = new Map<string, G>()
  const raised = new Map<A, number>()
  for (const line of guest) {
    const key = lineKey(line)
    const held = accountLines.get(key)
    if (held) {
      const quantity = Math.max(
        raised.get(held) ?? held.quantity,
        line.quantity
      )
      if (quantity > held.quantity) {
        raised.set(held, quantity)
      }
      continue
    }
    const earlier = added.get(key)
    if (!earlier || line.quantity > earlier.quantity) {
      added.set(key, line)
    }
  }
  return {
    add: [...added.values()],
    raise: [...raised].map(([line, quantity]) => ({ line, quantity })),
  }
}

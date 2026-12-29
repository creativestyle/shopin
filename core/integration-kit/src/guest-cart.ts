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

/** A cart's quantity of each product and variant, over all its lines of it, with the first such line. */
function totals<L extends MergeableLine>(lines: readonly L[]) {
  const byKey = new Map<string, { line: L; total: number }>()
  for (const line of lines) {
    const key = lineKey(line)
    const held = byKey.get(key)
    byKey.set(key, {
      line: held?.line ?? line,
      total: (held?.total ?? 0) + line.quantity,
    })
  }
  return byKey
}

/**
 * The project's one rule for a guest's cart at sign-in, every commerce integration follows it: the guest's lines join
 * the account's active cart of the same store and currency (with none, the guest cart becomes it), and a product both
 * carts hold keeps the higher of its two quantities, so what the account already holds is never counted twice. A cart
 * that holds a product in several lines holds their sum.
 */
export function mergeGuestCart<
  A extends MergeableLine,
  G extends MergeableLine,
>(account: readonly A[], guest: readonly G[]): GuestCartMerge<A, G> {
  const held = totals(account)
  const merge: GuestCartMerge<A, G> = { add: [], raise: [] }
  for (const [key, { line, total }] of totals(guest)) {
    const accountHolds = held.get(key)
    if (!accountHolds) {
      merge.add.push(
        total === line.quantity ? line : { ...line, quantity: total }
      )
    } else if (total > accountHolds.total) {
      // the account's first line of it takes the difference
      merge.raise.push({
        line: accountHolds.line,
        quantity: accountHolds.line.quantity + total - accountHolds.total,
      })
    }
  }
  return merge
}

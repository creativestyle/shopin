/** `Individual` lists the store's products; `IndividualExclusion` lists the products it hides. */
export type ProductSelectionMode = 'Individual' | 'IndividualExclusion'

/** A product's entry in a selection; without variant rules the whole product is meant. */
export interface ProductSelectionEntry {
  /** Inclusion only: the variants included, or all but these */
  variantSelection?: {
    type: 'includeOnly' | 'includeAllExcept'
    variants: readonly string[]
  }
  /** Exclusion only: hide these variants instead of the whole product */
  variantExclusion?: readonly string[]
}

/** A Product Selection as the store has it: its mode, whether the store has it active, and its products by key. */
export interface StoreProductSelection {
  mode: ProductSelectionMode
  active: boolean
  products: Readonly<Record<string, ProductSelectionEntry>>
}

function entryOf(
  selection: StoreProductSelection,
  product: string
): ProductSelectionEntry | undefined {
  return Object.hasOwn(selection.products, product)
    ? selection.products[product]
    : undefined
}

function includes(entry: ProductSelectionEntry, variant?: string): boolean {
  const rule = entry.variantSelection
  if (!rule) {
    return true
  }
  if (rule.type === 'includeOnly') {
    return variant === undefined
      ? rule.variants.length > 0
      : rule.variants.includes(variant)
  }
  return variant === undefined || !rule.variants.includes(variant)
}

function excludes(entry: ProductSelectionEntry, variant?: string): boolean {
  const variants = entry.variantExclusion
  if (!variants?.length) {
    return true
  }
  return variant !== undefined && variants.includes(variant)
}

/** Whether the store sells the product (or that variant) by the platform's rules; inactive selections count only when none is active. */
export function isInStoreAssortment(
  selections: readonly StoreProductSelection[],
  product: string,
  variant?: string
): boolean {
  const active = selections.filter((s) => s.active)
  if (active.length === 0) {
    return !selections.some((s) => s.mode === 'Individual')
  }
  const inclusions = active.filter((s) => s.mode === 'Individual')
  if (
    inclusions.length > 0 &&
    !inclusions.some((s) => {
      const entry = entryOf(s, product)
      return !!entry && includes(entry, variant)
    })
  ) {
    return false
  }
  return !active.some((s) => {
    const entry = s.mode === 'IndividualExclusion' && entryOf(s, product)
    return !!entry && excludes(entry, variant)
  })
}

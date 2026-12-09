/**
 * Sorting options for product collections.
 * These values are used as API parameters and URL query params.
 * Every commerce and search integration implements each of them (an exhaustive switch in each); an option goes
 * here only once all of them can sort by it.
 */
export const SORT_OPTIONS = {
  /** Sort by price ascending (low to high) */
  PRICE_ASC: 'price-asc',
  /** Sort by price descending (high to low) */
  PRICE_DESC: 'price-desc',
  /** Sort by newest products first */
  NEWEST: 'newest',
  /** Sort by name/brand alphabetically A-Z */
  NAME_ASC: 'name-asc',
  /** Sort by name/brand alphabetically Z-A */
  NAME_DESC: 'name-desc',
} as const

export type SortOption = (typeof SORT_OPTIONS)[keyof typeof SORT_OPTIONS]

/** Default sort option when none (or an unknown one) is specified */
export const DEFAULT_SORT_OPTION: SortOption = SORT_OPTIONS.NEWEST

/** List of all valid sort options, in the order the sort menu offers them */
export const VALID_SORT_OPTIONS = [
  SORT_OPTIONS.NEWEST,
  SORT_OPTIONS.PRICE_ASC,
  SORT_OPTIONS.PRICE_DESC,
  SORT_OPTIONS.NAME_ASC,
  SORT_OPTIONS.NAME_DESC,
] as const satisfies readonly SortOption[]

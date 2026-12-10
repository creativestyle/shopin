/**
 * Sorting options for product collections.
 * These values are used as API parameters and URL query params.
 * Every commerce and search integration implements each of them (an exhaustive switch in each); an option goes
 * here only once all of them can sort by it.
 */
export const SORT_OPTIONS = {
  /** Sort by how well a product matches the search query */
  BEST_MATCH: 'best-match',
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

const LISTING_SORTS = [
  SORT_OPTIONS.NEWEST,
  SORT_OPTIONS.PRICE_ASC,
  SORT_OPTIONS.PRICE_DESC,
  SORT_OPTIONS.NAME_ASC,
  SORT_OPTIONS.NAME_DESC,
] as const

/**
 * The sorts each listing offers, in the order its sort menu lists them; the first is the listing's default.
 * Best match needs a query, so only search offers it.
 */
export const SORT_OPTIONS_BY_LISTING = {
  category: LISTING_SORTS,
  search: [SORT_OPTIONS.BEST_MATCH, ...LISTING_SORTS],
} as const satisfies Record<string, readonly [SortOption, ...SortOption[]]>

export type Listing = keyof typeof SORT_OPTIONS_BY_LISTING

/** The sort a listing shows when the URL names none, or one it does not offer */
export const defaultSort = (listing: Listing): SortOption =>
  SORT_OPTIONS_BY_LISTING[listing][0]

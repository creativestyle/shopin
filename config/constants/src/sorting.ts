/**
 * Sorting options for product collections.
 * These values are used as API parameters and URL query params.
 * Every commerce and search integration implements each of them (an exhaustive switch in each); an option goes
 * here only once all of them can sort by it. One only some can sort by goes into OPTIONAL_SORT_OPTIONS.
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

/**
 * Sorts a commerce integration implements only when it says so (`sorts` of its product collection service): a
 * category listing offers one only then, and the integration is never asked for one it does not name.
 */
export const OPTIONAL_SORT_OPTIONS = {
  /** Sort by units sold in a recent period, most first */
  BEST_SELLING: 'best-selling',
} as const

export type OptionalSortOption =
  (typeof OPTIONAL_SORT_OPTIONS)[keyof typeof OPTIONAL_SORT_OPTIONS]

/** A sort a listing can offer: one every integration implements, or an optional one */
export type ListingSortOption = SortOption | OptionalSortOption

const LISTING_SORTS = [
  SORT_OPTIONS.NEWEST,
  SORT_OPTIONS.PRICE_ASC,
  SORT_OPTIONS.PRICE_DESC,
  SORT_OPTIONS.NAME_ASC,
  SORT_OPTIONS.NAME_DESC,
] as const

/**
 * The sorts each listing can offer, in the order its sort menu lists them; the first is the listing's default.
 * Best match needs a query, so only search offers it; best-selling only a category whose integration sorts by it.
 */
export const SORT_OPTIONS_BY_LISTING = {
  category: [
    SORT_OPTIONS.NEWEST,
    OPTIONAL_SORT_OPTIONS.BEST_SELLING,
    SORT_OPTIONS.PRICE_ASC,
    SORT_OPTIONS.PRICE_DESC,
    SORT_OPTIONS.NAME_ASC,
    SORT_OPTIONS.NAME_DESC,
  ],
  search: [SORT_OPTIONS.BEST_MATCH, ...LISTING_SORTS],
} as const satisfies Record<
  string,
  readonly [SortOption, ...ListingSortOption[]]
>

export type Listing = keyof typeof SORT_OPTIONS_BY_LISTING

/** The sort a listing shows when the URL names none, or one it does not offer */
export const defaultSort = (listing: Listing): SortOption =>
  SORT_OPTIONS_BY_LISTING[listing][0]

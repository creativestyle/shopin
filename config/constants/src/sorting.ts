/**
 * Sorting options for product collections.
 * These values are used as API parameters and URL query params.
 * Every commerce and search integration implements each one its listing offers (an exhaustive switch in each);
 * best-selling is the one a commerce integration may leave out (`bestSelling` of its listing).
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
  /** Sort by units sold in a recent period, most first; the commerce integration has to count sales */
  BEST_SELLING: 'best-selling',
  /** Sort by name/brand alphabetically A-Z */
  NAME_ASC: 'name-asc',
  /** Sort by name/brand alphabetically Z-A */
  NAME_DESC: 'name-desc',
} as const

export type SortOption = (typeof SORT_OPTIONS)[keyof typeof SORT_OPTIONS]

const LISTING_SORTS = [
  SORT_OPTIONS.PRICE_ASC,
  SORT_OPTIONS.PRICE_DESC,
  SORT_OPTIONS.NAME_ASC,
  SORT_OPTIONS.NAME_DESC,
] as const

/**
 * The sorts each listing offers, in the order its sort menu lists them; the first is the listing's default.
 * Best match needs a query, so only search offers it. Best-selling needs sales counts, so only a category offers it,
 * and only while its commerce integration has them (`sortOptions` of the page's answer).
 */
export const SORT_OPTIONS_BY_LISTING = {
  category: [SORT_OPTIONS.NEWEST, SORT_OPTIONS.BEST_SELLING, ...LISTING_SORTS],
  search: [SORT_OPTIONS.BEST_MATCH, SORT_OPTIONS.NEWEST, ...LISTING_SORTS],
} as const satisfies Record<string, readonly [SortOption, ...SortOption[]]>

export type Listing = keyof typeof SORT_OPTIONS_BY_LISTING

export type SearchSortOption = (typeof SORT_OPTIONS_BY_LISTING.search)[number]

/** The sort a listing shows when the URL names none, or one it does not offer */
export const defaultSort = <L extends Listing>(
  listing: L
): (typeof SORT_OPTIONS_BY_LISTING)[L][0] => SORT_OPTIONS_BY_LISTING[listing][0]

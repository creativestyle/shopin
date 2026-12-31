export const ITEMS_PER_PAGE = 24
export const MIN_PAGE = 1
export const MIN_ITEMS_PER_PAGE = 1
export const MAX_ITEMS_PER_PAGE = 100

/** Page size for product carousel teasers (BFF enrichment). */
export const PRODUCT_CAROUSEL_PAGE_SIZE = 12

// The most a request may ask for; a higher value is answered with 400.
/** The last listing page: commercetools pages the first 10,000 results, so even one item a page needs no more. */
export const MAX_PAGE = 10_000
/** The wishlist's hearts read the whole list in one request. */
export const MAX_WISHLIST_ITEMS_PER_PAGE = 1000
export const MAX_ORDERS_PER_REQUEST = 500
export const MAX_ORDERS_OFFSET = 1_000_000
/** Leaves room for currencies with large amounts, such as IDR. */
export const MAX_PRICE_IN_CENTS = 1_000_000_000_000

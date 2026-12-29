/**
 * The most calls one request sends to a platform at once over a list (carousels of a page, products of an order).
 * It counts calls, not entries: an entry that sends two takes two. 20 is the default concurrency of commercetools'
 * own request queue.
 */
export const MAX_PARALLEL_CALLS = 20

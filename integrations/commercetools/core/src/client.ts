export type { ByProjectKeyRequestBuilder as Client } from '@commercetools/platform-sdk'

/*
 * How long a commercetools call may take, all its attempts and its body included, before it is aborted and answers
 * 504. commercetools' guide (https://docs.commercetools.com/api/error-handling) gives about 1 s for a read by id, up
 * to 5 s for a query and 5 to 10 s for a cart, order or product write, never above 60 s. The two read values add 2 s:
 * the longest wait a rate-limited read is retried after. An API Extension runs inside the call: allow its time on top.
 */
/** A write, and a token request. */
export const COMMERCETOOLS_TIMEOUT_MS = 10_000
/** A read by id or key. */
export const COMMERCETOOLS_READ_BY_ID_TIMEOUT_MS = 3_000
/** Any other read: a predicate query, a list or Product Search. */
export const COMMERCETOOLS_QUERY_TIMEOUT_MS = 7_000

import type { _SearchQuery } from '@commercetools/platform-sdk'
import type { BestSeller } from '../sales/sales-counter'

/** Product Search's most values per `exact` expression, and most results a request */
const VALUES_PER_EXACT = 100
const SEARCH_MAX_LIMIT = 100

/** Ids of the listing's products matching `query`, as the listing's search sorts them, `limit` from `offset` */
export type IdSearch = (
  query: _SearchQuery,
  offset: number,
  limit: number
) => Promise<{ ids: string[]; total: number }>

function byId(ids: readonly string[]): _SearchQuery {
  const chunks: _SearchQuery[] = []
  for (let i = 0; i < ids.length; i += VALUES_PER_EXACT) {
    chunks.push({
      exact: { field: 'id', values: ids.slice(i, i + VALUES_PER_EXACT) },
    })
  }
  return chunks.length === 1 ? chunks[0]! : { or: chunks }
}

/**
 * The ids of a best-selling page. The listing's best sellers come first, most units first; equal ones keep the
 * search's order (newest first, then by id). The listing's other products follow in that order. Product Search sorts
 * by product data only, so the best sellers are looked up among the listing by their ids.
 */
export async function bestSellingPage(
  search: IdSearch,
  query: _SearchQuery,
  bestSellers: readonly BestSeller[],
  offset: number,
  limit: number
): Promise<string[]> {
  if (!bestSellers.length) {
    return (await search(query, offset, limit)).ids
  }
  const units = new Map(bestSellers.map(({ id, units }) => [id, units]))
  const ranked = byId(bestSellers.map(({ id }) => id))
  const listed: string[] = []
  for (let from = 0; ; from += SEARCH_MAX_LIMIT) {
    const { ids, total } = await search(
      { and: [query, ranked] },
      from,
      SEARCH_MAX_LIMIT
    )
    listed.push(...ids)
    if (!ids.length || listed.length >= total) {
      break
    }
  }
  listed.sort((a, b) => units.get(b)! - units.get(a)!)
  const page = listed.slice(offset, offset + limit)
  if (page.length === limit) {
    return page
  }
  const rest = await search(
    { and: [query, { not: [ranked] }] },
    Math.max(0, offset - listed.length),
    limit - page.length
  )
  return [...page, ...rest.ids]
}

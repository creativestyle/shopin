import type { Client } from '@integrations/commercetools-core'
import {
  ProductProjectionPagedQueryApiResponseSchema,
  type ProductProjectionApiResponse,
} from '../schemas/product-projection'
import { buildInClause } from './build-in-clause'
import { fetchPublishedTailorings } from './fetch-tailorings'
import { withVariants } from './standalone-variants'
import { applyTailoring } from '../mappers/product-tailoring'
import type { PriceSelection } from '../config/stores'

/**
 * Fetches Product Projections by product IDs, with the store's published tailoring merged in.
 * Used as the data-integration step after Product Search
 * (which no longer returns `productProjection` inline).
 * On a Modular project the products get the variants a card shows, or those with the numbers `listed`.
 *
 * @see https://docs.commercetools.com/api/releases/2025-12-11-deprecated-product-projection-parameters-in-product-search
 */
export async function fetchProjectionsByIds(
  client: Client,
  ids: string[],
  language: string,
  prices: PriceSelection,
  storeKey: string,
  listed?: number[]
): Promise<ProductProjectionApiResponse[]> {
  if (ids.length === 0) {
    return []
  }

  const wherePredicate = buildInClause('id', ids)

  const [response, tailorings] = await Promise.all([
    client
      .productProjections()
      .get({
        queryArgs: {
          where: wherePredicate,
          staged: false,
          localeProjection: language,
          ...prices,
          limit: ids.length,
        },
      })
      .execute(),
    fetchPublishedTailorings(client, storeKey, ids),
  ])

  const parsed = ProductProjectionPagedQueryApiResponseSchema.parse(
    response.body
  )
  const products = await withVariants(client, parsed.results, {
    read: listed ?? 'card',
    prices,
  })
  return products.map((product) =>
    applyTailoring(product, tailorings?.get(product.id))
  )
}

import { Logger } from '@nestjs/common'
import { markDegraded } from '@core/integration-kit'
import type { Client } from '@integrations/commercetools-core'
import {
  ProductTailoringPagedQueryApiResponseSchema,
  type ProductTailoringDataApiResponse,
} from '../schemas/product-tailoring'
import { buildInClause } from './build-in-clause'

const logger = new Logger('ProductTailoring')

/** The store's published tailoring (`current`) per product id; `undefined` when the read failed (logged). */
export async function fetchPublishedTailorings(
  client: Client,
  storeKey: string,
  productIds: string[]
): Promise<Map<string, ProductTailoringDataApiResponse> | undefined> {
  if (productIds.length === 0) {
    return new Map()
  }
  try {
    const response = await client
      .inStoreKeyWithStoreKeyValue({ storeKey })
      .productTailoring()
      .get({
        queryArgs: {
          where: `published = true and product(${buildInClause('id', productIds)})`,
          limit: productIds.length,
        },
      })
      .execute()
    const { results } = ProductTailoringPagedQueryApiResponseSchema.parse(
      response.body
    )
    return new Map(
      results
        .filter((tailoring) => tailoring.published === true)
        .map((tailoring) => [tailoring.product.id, tailoring.current])
    )
  } catch (err) {
    markDegraded()
    logger.warn(
      { err, ctStoreKey: storeKey },
      `Failed to read product tailoring in commercetools Store "${storeKey}".`
    )
    return undefined
  }
}

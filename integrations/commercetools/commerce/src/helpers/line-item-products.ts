import { z } from 'zod'
import type { Client } from '@integrations/commercetools-core'
import { LineItemProductReadSchema } from '../schemas/cart'
import type { CartApiResponse } from '../schemas/cart'
import type { LineItemProducts } from '../mappers/cart'
import { buildInClause } from './build-in-clause'
import { withVariants } from './standalone-variants'

const PAGE_LIMIT = 500

/** The published products of the cart's line items, with their product types. */
export async function fetchLineItemProducts(
  client: Client,
  cart: CartApiResponse
): Promise<LineItemProducts> {
  const ids = [...new Set((cart.lineItems ?? []).map((i) => i.productId))]
  if (ids.length === 0) {
    return new Map()
  }
  const { body } = await client
    .productProjections()
    .get({
      queryArgs: {
        where: buildInClause('id', ids),
        expand: ['productType'],
        limit: Math.min(ids.length, PAGE_LIMIT),
      },
    })
    .execute()
  const products = await withVariants(
    client,
    z.array(LineItemProductReadSchema).parse(body.results),
    { read: 'all' }
  )
  return new Map(products.map((product) => [product.id, product]))
}

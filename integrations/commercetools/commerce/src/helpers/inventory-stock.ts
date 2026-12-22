import type { Client } from '@integrations/commercetools-core'
import { buildInClause } from './build-in-clause'

const PAGE_LIMIT = 500

/** The key of a line's stock: its SKU and supply channel. */
export function toStockKey(sku: string, supplyChannelId?: string): string {
  return JSON.stringify([sku, supplyChannelId ?? null])
}

/** The available quantity of the SKUs' inventory entries, by `toStockKey`; a SKU without an entry has none. */
export async function fetchStockByKey(
  client: Client,
  skus: string[]
): Promise<Map<string, number>> {
  const stockByKey = new Map<string, number>()
  let offset = 0

  while (true) {
    const response = await client
      .inventory()
      .get({
        queryArgs: {
          where: buildInClause('sku', skus),
          limit: PAGE_LIMIT,
          offset,
        },
      })
      .execute()

    const results = response.body.results ?? []

    for (const entry of results) {
      if (entry.sku == null || entry.availableQuantity == null) {
        continue
      }
      stockByKey.set(
        toStockKey(entry.sku, entry.supplyChannel?.id),
        entry.availableQuantity
      )
    }

    if (results.length < PAGE_LIMIT) {
      return stockByKey
    }

    offset += results.length
  }
}

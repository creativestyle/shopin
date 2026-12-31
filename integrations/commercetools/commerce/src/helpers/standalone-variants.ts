import type { Client } from '@integrations/commercetools-core'
import type { PriceSelection } from '../config/stores'
import type { AttributeApiResponse } from '../schemas/attribute'
import type { ProductVariantApiResponse } from '../schemas/product-variant'
import {
  VariantProjectionPagedQueryApiResponseSchema,
  type VariantProjectionApiResponse,
} from '../schemas/variant-projection'
import { buildInClause } from './build-in-clause'
import { fetchStockByKey, toStockKey } from './inventory-stock'

const PAGE_LIMIT = 500
/** The offset commercetools accepts at most, and its limit of variants per product */
const MAX_VARIANTS = 10_000
const SKUS_PER_READ = 200
const PARALLEL_READS = 5

interface VariantRead {
  /** Every variant, what a card shows (the first, and whether there are more), or the variants with these numbers */
  read: 'all' | 'card' | number[]
  prices?: PriceSelection
  /** Read the variants' stock too */
  stock?: boolean
}

/** A product as read: on a Modular project it comes without its variants. */
interface ReadProduct {
  id: string
  attributes?: AttributeApiResponse[]
  masterVariant?: ProductVariantApiResponse
}

type WithVariants<T> = T & {
  masterVariant: ProductVariantApiResponse
  /** Its variants are resources of their own (a Modular project) */
  standalone?: true
}

/** `run` for every `size` of `total` items by their offset, at most PARALLEL_READS at a time, until `done` */
async function inPages<R>(
  total: number,
  size: number,
  run: (offset: number) => Promise<R[]>,
  done: (found: R[]) => boolean = () => false
): Promise<R[]> {
  const found: R[] = []
  for (
    let from = 0;
    from < total && !done(found);
    from += size * PARALLEL_READS
  ) {
    const offsets = Array.from(
      { length: PARALLEL_READS },
      (_, i) => from + i * size
    )
    found.push(
      ...(await Promise.all(offsets.filter((o) => o < total).map(run))).flat()
    )
  }
  return found
}

/** The products a card cannot be shown of yet: their default variant, or whether they have a second one, is unknown */
function unsettled(ids: string[], found: VariantProjectionApiResponse[]) {
  return ids.filter((id) => {
    const own = found.filter((v) => v.product.id === id)
    return own.length < 2 || !own.some((v) => v.default)
  })
}

async function fetchVariants(
  client: Client,
  ids: string[],
  options: VariantRead
): Promise<VariantProjectionApiResponse[]> {
  if (ids.length === 0) {
    return []
  }
  const { read, prices } = options
  const numbers = Array.isArray(read)
    ? ` and variantId in (${[...new Set(read)].join(', ')})`
    : ''
  const fetchPage = async (offset: number) => {
    const { body } = await client
      .variantProjections()
      .get({
        queryArgs: {
          where: `product(${buildInClause('id', ids)})${numbers}`,
          staged: false,
          ...prices,
          sort: 'id asc',
          limit: PAGE_LIMIT,
          offset,
        },
      })
      .execute()
    return VariantProjectionPagedQueryApiResponseSchema.parse(body)
  }

  const { results, total } = await fetchPage(0)
  if (total <= PAGE_LIMIT) {
    return results
  }
  const open = read === 'card' ? unsettled(ids, results) : ids
  if (open.length < ids.length) {
    // Only the products still open are read on
    return [
      ...results.filter((v) => !open.includes(v.product.id)),
      ...(await fetchVariants(client, open, options)),
    ]
  }
  if (total >= MAX_VARIANTS && ids.length > 1) {
    // As many as an offset reaches, where commercetools stops counting, or more: read in halves
    const half = Math.ceil(ids.length / 2)
    return [
      ...(await fetchVariants(client, ids.slice(0, half), options)),
      ...(await fetchVariants(client, ids.slice(half), options)),
    ]
  }
  const rest = await inPages(
    Math.min(total, MAX_VARIANTS) - PAGE_LIMIT,
    PAGE_LIMIT,
    async (offset) => (await fetchPage(PAGE_LIMIT + offset)).results,
    (found) =>
      read === 'card' && unsettled(ids, [...results, ...found]).length === 0
  )
  return [...results, ...rest]
}

/**
 * The products with their variants. One that comes with its master variant (a Classic project) is returned as it is,
 * without a request. On a Modular project the variants are read and put where a Classic product has them: the default
 * one, else the lowest number, as the master variant, without the product's own attributes. A product with no published
 * variant is left out.
 */
export async function withVariants<T extends ReadProduct>(
  client: Client,
  products: T[],
  options: VariantRead
): Promise<WithVariants<T>[]> {
  const ids = products.filter((p) => !p.masterVariant).map((p) => p.id)
  const found = await fetchVariants(client, ids, options)
  const skus = options.stock ? found.flatMap(({ sku }) => sku ?? []) : []
  const stock = new Map(
    await inPages(skus.length, SKUS_PER_READ, async (offset) => [
      ...(await fetchStockByKey(
        client,
        skus.slice(offset, offset + SKUS_PER_READ)
      )),
    ])
  )

  return products.flatMap((product) => {
    if (product.masterVariant) {
      return product as WithVariants<T>
    }
    const shared = new Set(product.attributes?.map(({ name }) => name))
    const [masterVariant, ...variants] = found
      .filter((v) => v.product.id === product.id)
      .sort(
        (a, b) =>
          Number(!!b.default) - Number(!!a.default) || a.variantId - b.variantId
      )
      .map(({ variantId, sku, price, images, attributes }) => ({
        id: variantId,
        sku,
        price,
        images,
        attributes: attributes?.filter(({ name }) => !shared.has(name)),
        availability: { availableQuantity: stock.get(toStockKey(sku ?? '')) },
      }))
    return masterVariant
      ? { ...product, masterVariant, variants, standalone: true as const }
      : []
  })
}

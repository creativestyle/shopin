import type {
  ProductSelectionAssignment,
  ProductVariantSelection,
  _SearchQuery,
} from '@commercetools/platform-sdk'
import { Logger } from '@nestjs/common'
import type { Client } from '@integrations/commercetools-core'
import type { StoreAssortment } from '../config/stores'
import { buildInClause } from './build-in-clause'
import { isNotFoundError } from './is-not-found-error'

const logger = new Logger('CommercetoolsAssortment')

/** Variant selection types, with the legacy names the SDK still lists */
const INCLUDE_ONLY = new Set(['includeOnly', 'inclusion'])
const INCLUDE_ALL_EXCEPT = new Set(['includeAllExcept', 'exclusion'])
/** Unknown types already warned about, so each is logged once */
const warnedTypes = new Set<string>()

/** The Product Search criterion for the store's assortment: none for a store with the whole catalog. */
export function assortmentFilter(
  assortment: StoreAssortment
): _SearchQuery | undefined {
  return assortment.kind === 'all'
    ? undefined
    : { exact: { field: 'stores', value: assortment.storeId } }
}

/** `query` limited by `filter`, which leads as in Product Search's query template. */
export function withAssortment(
  query: _SearchQuery,
  filter: _SearchQuery | undefined
): _SearchQuery {
  if (!filter) {
    return query
  }
  const parts = 'and' in query && Array.isArray(query.and) ? query.and : [query]
  return { and: [filter, ...parts] }
}

/** Whether a variant, by its SKU, is in the store's assortment */
export type OfferedVariant = (sku: string | undefined) => boolean

function selects(
  selection: ProductVariantSelection | undefined,
  sku: string | undefined
): boolean {
  if (!selection) {
    return true
  }
  const type: string = selection.type
  const listed = sku !== undefined && selection.skus.includes(sku)
  if (INCLUDE_ONLY.has(type)) {
    return listed
  }
  if (INCLUDE_ALL_EXCEPT.has(type)) {
    return !listed
  }
  if (!warnedTypes.has(type)) {
    warnedTypes.add(type)
    logger.warn(
      `Variant selection type "${type}" is unknown: its variants are not filtered`
    )
  }
  return true
}

/** `null` when the store does not offer the product (commercetools' in-store answer), else which variants it offers. */
export async function offeredVariants(
  client: Client,
  assortment: StoreAssortment,
  productId: string
): Promise<OfferedVariant | null> {
  if (assortment.kind === 'all') {
    return () => true
  }
  if (assortment.kind === 'none') {
    return null
  }
  const inStore = client.inStoreKeyWithStoreKeyValue({
    storeKey: assortment.storeKey,
  })
  const [offered, assignments] = await Promise.all([
    inStore
      .productProjections()
      .withId({ ID: productId })
      .head()
      .execute()
      .then(
        () => true,
        (err: unknown) => {
          if (isNotFoundError(err)) {
            return false
          }
          throw err
        }
      ),
    inStore
      .productSelectionAssignments()
      .get({
        queryArgs: {
          where: `product(${buildInClause('id', [productId])})`,
          limit: 500,
        },
      })
      .execute()
      .then(({ body }) => body.results),
  ])
  if (!offered) {
    return null
  }
  const modes = new Map(assortment.selections.map((s) => [s.id, s.mode]))
  const isExclusion = (a: ProductSelectionAssignment) =>
    (modes.get(a.productSelection.id) ??
      (a.variantExclusion ? 'IndividualExclusion' : 'Individual')) ===
    'IndividualExclusion'
  const inclusions = assignments.filter((a) => !isExclusion(a))
  const exclusions = assignments.filter(isExclusion)
  return (sku) =>
    (inclusions.length === 0 ||
      inclusions.some((a) => selects(a.variantSelection, sku))) &&
    !exclusions.some(
      (a) =>
        !a.variantExclusion ||
        (sku !== undefined && a.variantExclusion.skus.includes(sku))
    )
}

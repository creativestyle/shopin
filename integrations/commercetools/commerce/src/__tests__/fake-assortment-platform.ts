import { CommercetoolsStores } from '../config/stores'
import { ProductService } from '../services/product.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { CartService } from '../services/cart.service'

type VariantSelection = {
  type: 'includeOnly' | 'includeAllExcept'
  skus: string[]
}

export interface FakeSelection {
  id: string
  mode: 'Individual' | 'IndividualExclusion'
  assignments: {
    productId: string
    variantSelection?: VariantSelection
    variantExclusion?: { skus: string[] }
  }[]
}

export interface FakeStore {
  id: string
  key: string
  selections: { selection: FakeSelection; active: boolean }[]
}

interface FakeProduct {
  id: string
  name: string
  slug: string
  /** The first is the master variant */
  skus: string[]
}

/** Shirt in three sizes, pants and a shoe, all in the category "shirts" */
export const CATALOG: FakeProduct[] = [
  {
    id: 'shirt',
    name: 'Shirt',
    slug: 'shirt',
    skus: ['SHIRT-S', 'SHIRT-M', 'SHIRT-L'],
  },
  { id: 'pants', name: 'Pants', slug: 'pants', skus: ['PANTS'] },
  { id: 'shoe', name: 'Shoe', slug: 'shoe', skus: ['SHOE'] },
]

const CATEGORY = {
  id: 'c-1',
  slug: { 'en-US': 'shirts' },
  name: { 'en-US': 'Shirts' },
  ancestors: [],
}

const selects = (selection: VariantSelection | undefined, sku: string) =>
  !selection ||
  (selection.type === 'includeOnly') === selection.skus.includes(sku)

/** The SKUs of `product` commercetools offers in `store`, by its documented Store assortment rules */
export function offeredSkus(store: FakeStore, product: FakeProduct): string[] {
  if (store.selections.length === 0) {
    return product.skus
  }
  const active = store.selections.filter((s) => s.active)
  if (active.length === 0) {
    return store.selections.some((s) => s.selection.mode === 'Individual')
      ? []
      : product.skus
  }
  const assigned = (mode: FakeSelection['mode']) =>
    active
      .filter((s) => s.selection.mode === mode)
      .flatMap((s) => s.selection.assignments)
  const hasInclusion = active.some((s) => s.selection.mode === 'Individual')
  const inclusions = assigned('Individual').filter(
    (a) => a.productId === product.id
  )
  const exclusions = assigned('IndividualExclusion').filter(
    (a) => a.productId === product.id
  )
  return product.skus.filter(
    (sku) =>
      (!hasInclusion ||
        inclusions.some((a) => selects(a.variantSelection, sku))) &&
      !exclusions.some(
        (a) => !a.variantExclusion || a.variantExclusion.skus.includes(sku)
      )
  )
}

const notFound = () =>
  Object.assign(new Error('URI not found'), {
    statusCode: 404,
    body: { errors: [{ code: 'ResourceNotFound' }] },
  })

const projection = (p: FakeProduct) => ({
  id: p.id,
  createdAt: '2020-01-01T00:00:00.000Z',
  name: { 'en-US': p.name },
  slug: { 'en-US': p.slug },
  masterVariant: { id: 1, sku: p.skus[0] },
  variants: p.skus.slice(1).map((sku, i) => ({ id: i + 2, sku })),
  categories: [{ typeId: 'category', id: CATEGORY.id }],
})

const answer = (body: unknown) => ({ execute: async () => ({ body }) })
const fail = (error: Error) => ({ execute: () => Promise.reject(error) })

/** A commercetools project over CATALOG with one store, answering the calls the catalog and cart services make. */
export function fakePlatform(store: FakeStore) {
  const offered = (p: FakeProduct) => offeredSkus(store, p).length > 0

  type Query = Record<string, unknown>
  const matches = (query: Query, p: FakeProduct): boolean => {
    if (Array.isArray(query.and)) {
      return (query.and as Query[]).every((q) => matches(q, p))
    }
    if (Array.isArray(query.or)) {
      return (query.or as Query[]).some((q) => matches(q, p))
    }
    if (query.exact) {
      const { field, value, values } = query.exact as Query
      const wanted = (values as unknown[] | undefined) ?? [value]
      if (field === 'stores') {
        return wanted.includes(store.id) && offered(p)
      }
      if (field === 'id') {
        return wanted.includes(p.id)
      }
      if (field === 'categoriesSubTree') {
        return wanted.includes(CATEGORY.id)
      }
    }
    if (query.wildcard) {
      const { value } = query.wildcard as { value: string }
      const pattern = value.split('*').map((s) => s.replace(/\W/g, '\\$&'))
      return new RegExp(`^${pattern.join('.*')}$`, 'i').test(p.name)
    }
    throw new Error(
      `The fake Product Search cannot answer ${JSON.stringify(query)}`
    )
  }

  const searchBodies: { query: Query }[] = []
  const search = jest.fn(
    ({ body }: { body: { query: Query; limit?: number; offset?: number } }) => {
      searchBodies.push(body)
      const hits = CATALOG.filter((p) => matches(body.query, p))
      const offset = body.offset ?? 0
      return answer({
        results: hits
          .slice(offset, offset + (body.limit ?? 20))
          .map(({ id }) => ({ id })),
        total: hits.length,
        facets: [],
      })
    }
  )

  const byWhere = (where: string) => {
    const slug = /^slug\(en-US="(.+)"\)$/.exec(where)?.[1]
    if (slug) {
      return CATALOG.filter((p) => p.slug === slug)
    }
    const ids = /^id in \((.+)\)$/.exec(where)?.[1]
    if (ids) {
      const wanted = JSON.parse(`[${ids}]`) as string[]
      return CATALOG.filter((p) => wanted.includes(p.id))
    }
    throw new Error(`The fake projections query cannot answer ${where}`)
  }
  const product = (id: string) => CATALOG.find((p) => p.id === id)
  const productIdOf = (where: string) =>
    /^product\(id in \("(.+)"\)\)$/.exec(where)?.[1]

  const cartPost = jest.fn(() => fail(new Error('stop after the call')))
  const client = {
    stores: () => ({
      withKey: ({ key }: { key: string }) => ({
        get: () =>
          key === store.key
            ? answer({
                id: store.id,
                key: store.key,
                distributionChannels: [],
                productSelections: store.selections.map(
                  ({ selection, active }) => ({
                    productSelection: {
                      typeId: 'product-selection',
                      id: selection.id,
                      obj: { id: selection.id, mode: selection.mode },
                    },
                    active,
                  })
                ),
              })
            : fail(notFound()),
      }),
    }),
    products: () => ({ search: () => ({ post: search }) }),
    productProjections: () => ({
      get: ({ queryArgs }: { queryArgs: { where: string } }) =>
        answer({ results: byWhere(queryArgs.where).map(projection) }),
      withId: ({ ID }: { ID: string }) => ({
        get: () => {
          const p = product(ID)
          return p ? answer(projection(p)) : fail(notFound())
        },
      }),
    }),
    categories: () => ({
      get: () => answer({ results: [CATEGORY] }),
    }),
    inStoreKeyWithStoreKeyValue: ({ storeKey }: { storeKey: string }) => ({
      productProjections: () => ({
        withId: ({ ID }: { ID: string }) => ({
          head: () => {
            const p = product(ID)
            return storeKey === store.key && p && offered(p)
              ? answer(undefined)
              : fail(Object.assign(new Error('Not Found'), { statusCode: 404 }))
          },
        }),
      }),
      productSelectionAssignments: () => ({
        get: ({ queryArgs }: { queryArgs: { where: string } }) => {
          const id = productIdOf(queryArgs.where)
          return answer({
            results: store.selections
              .filter((s) => s.active)
              .flatMap(({ selection }) =>
                selection.assignments
                  .filter((a) => a.productId === id)
                  .map(({ productId, ...variants }) => ({
                    product: { typeId: 'product', id: productId },
                    productSelection: {
                      typeId: 'product-selection',
                      id: selection.id,
                    },
                    ...variants,
                  }))
              ),
          })
        },
      }),
    }),
    me: () => ({ carts: () => ({ withId: () => ({ post: cartPost }) }) }),
  }

  const language = { getCurrentLanguage: () => 'en-US' }
  const noAttributes = { getFilterableAttributes: async () => [] }
  const stores = new CommercetoolsStores(
    { storeKeys: { 'en-US': store.key, 'de-DE': store.key } },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
  jest
    .spyOn(CartService.prototype as never, 'getCartVersion')
    .mockResolvedValue(1 as never)

  return {
    searchBodies,
    cartPost,
    product: new ProductService(client as never, language as never, stores),
    search: new ProductSearchService(
      client as never,
      language as never,
      noAttributes as never,
      stores
    ),
    collection: new ProductCollectionService(
      client as never,
      language as never,
      noAttributes as never,
      stores
    ),
    cart: new CartService(
      { getClient: async () => client } as never,
      { getClient: () => client } as never,
      language as never,
      stores
    ),
  }
}

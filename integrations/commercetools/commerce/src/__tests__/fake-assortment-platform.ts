import { mock } from 'node:test'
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
    name: 'Summer Shirt',
    slug: 'shirt',
    skus: ['SHIRT-S', 'SHIRT-M', 'SHIRT-L'],
  },
  { id: 'pants', name: 'Summer Pants', slug: 'pants', skus: ['PANTS'] },
  { id: 'shoe', name: 'Summer Shoe', slug: 'shoe', skus: ['SHOE'] },
]

const CATEGORY = {
  id: 'c-1',
  slug: { 'en-US': 'shirts', 'de-DE': 'shirts' },
  name: { 'en-US': 'Shirts', 'de-DE': 'Shirts' },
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

const LANGUAGES = ['en-US', 'de-DE']
const localized = (text: string) =>
  Object.fromEntries(LANGUAGES.map((language) => [language, text]))

const projection = (p: FakeProduct) => ({
  id: p.id,
  createdAt: '2020-01-01T00:00:00.000Z',
  name: localized(p.name),
  slug: localized(p.slug),
  masterVariant: { id: 1, sku: p.skus[0] },
  variants: p.skus.slice(1).map((sku, i) => ({ id: i + 2, sku })),
  categories: [{ typeId: 'category', id: CATEGORY.id }],
})

type Query = Record<string, unknown>
export interface SearchBody {
  query: Query
  limit?: number
  offset?: number
}

/** What a commercetools project over CATALOG with these stores answers; `undefined` for a 404. */
export function assortmentPlatform(stores: FakeStore[]) {
  const offered = (store: FakeStore | undefined, p: FakeProduct) =>
    !!store && offeredSkus(store, p).length > 0
  const product = (id: string) => CATALOG.find((p) => p.id === id)
  const storeByKey = (key: string) => stores.find((s) => s.key === key)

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
        return wanted.some((id) =>
          offered(
            stores.find((s) => s.id === id),
            p
          )
        )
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

  return {
    store: (key: string) => {
      const store = storeByKey(key)
      return (
        store && {
          id: store.id,
          key: store.key,
          distributionChannels: [],
          productSelections: store.selections.map(({ selection, active }) => ({
            productSelection: {
              typeId: 'product-selection',
              id: selection.id,
              obj: { id: selection.id, mode: selection.mode },
            },
            active,
          })),
        }
      )
    },
    search: ({ query, limit = 20, offset = 0 }: SearchBody) => {
      const hits = CATALOG.filter((p) => matches(query, p))
      return {
        results: hits.slice(offset, offset + limit).map(({ id }) => ({ id })),
        total: hits.length,
        facets: [],
      }
    },
    projections: (where: string) => {
      const slug = /^slug\([a-z]{2}-[A-Z]{2}="(.+)"\)$/.exec(where)?.[1]
      const ids = /^id in \((.+)\)$/.exec(where)?.[1]
      const wanted = ids ? (JSON.parse(`[${ids}]`) as string[]) : []
      if (!slug && !ids) {
        throw new Error(`The fake projections query cannot answer ${where}`)
      }
      return {
        results: CATALOG.filter((p) =>
          slug ? p.slug === slug : wanted.includes(p.id)
        ).map(projection),
      }
    },
    projection: (id: string) => {
      const p = product(id)
      return p && projection(p)
    },
    categories: () => ({ results: [CATEGORY] }),
    /** The in-store projection: whether the store offers the product */
    offeredIn: (storeKey: string, id: string) => {
      const p = product(id)
      return !!p && offered(storeByKey(storeKey), p)
    },
    assignments: (storeKey: string, where: string) => {
      const id = /^product\(id in \("(.+)"\)\)$/.exec(where)?.[1]
      return {
        results: (storeByKey(storeKey)?.selections ?? [])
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
      }
    },
  }
}

const answer = (body: unknown) => ({ execute: async () => ({ body }) })
const fail = (error: Error) => ({ execute: () => Promise.reject(error) })
const answerOr404 = (body: unknown) => (body ? answer(body) : fail(notFound()))

/** The cart update the services post: its actions */
export interface CartUpdate {
  body: { actions: { variantId?: number }[] }
}

/** The fake project as an SDK client with one store, for the catalog and cart services; restore with mock.restoreAll(). */
export function fakePlatform(store: FakeStore) {
  const platform = assortmentPlatform([store])
  const searchBodies: SearchBody[] = []
  const search = ({ body }: { body: SearchBody }) => {
    searchBodies.push(body)
    return answer(platform.search(body))
  }
  const cartPost = mock.fn<(request: CartUpdate) => ReturnType<typeof fail>>(
    () => fail(new Error('stop after the call'))
  )
  const client = {
    stores: () => ({
      withKey: ({ key }: { key: string }) => ({
        get: () => answerOr404(platform.store(key)),
      }),
    }),
    products: () => ({ search: () => ({ post: search }) }),
    productProjections: () => ({
      get: ({ queryArgs }: { queryArgs: { where: string } }) =>
        answer(platform.projections(queryArgs.where)),
      withId: ({ ID }: { ID: string }) => ({
        get: () => answerOr404(platform.projection(ID)),
      }),
    }),
    categories: () => ({ get: () => answer(platform.categories()) }),
    inStoreKeyWithStoreKeyValue: ({ storeKey }: { storeKey: string }) => ({
      productProjections: () => ({
        withId: ({ ID }: { ID: string }) => ({
          head: () =>
            platform.offeredIn(storeKey, ID)
              ? answer(undefined)
              : fail(
                  Object.assign(new Error('Not Found'), { statusCode: 404 })
                ),
        }),
      }),
      productSelectionAssignments: () => ({
        get: ({ queryArgs }: { queryArgs: { where: string } }) =>
          answer(platform.assignments(storeKey, queryArgs.where)),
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
  mock.method(
    CartService.prototype as unknown as { getCartVersion: () => unknown },
    'getCartVersion',
    async () => 1
  )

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

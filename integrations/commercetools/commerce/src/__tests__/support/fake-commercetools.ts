// A fake commercetools API over a small synthetic world (catalog, tailorings, stores, carts); an unexpected request fails loudly
import http from 'node:http'
import type { AddressInfo } from 'node:net'

/** The store of each language FAKE_ENV names */
export const FAKE_STORES = {
  'en-US': 'fake-us-store',
  'de-DE': 'fake-de-store',
} as const

/** The environment the fake answers under */
export const FAKE_ENV: Record<string, string> = {
  COMMERCETOOLS_PROJECT_KEY: 'fake-project',
  COMMERCETOOLS_CLIENT_ID: 'fake-client',
  COMMERCETOOLS_CLIENT_SECRET: 'fake-secret',
  COMMERCETOOLS_API_URL: 'https://api.fake.commercetools.test',
  COMMERCETOOLS_AUTH_URL: 'https://auth.fake.commercetools.test',
  COMMERCETOOLS_STORE_KEYS: Object.entries(FAKE_STORES)
    .map(([language, key]) => `${language}:${key}`)
    .join(','),
}

type Localized = Record<string, string>

const money = (centAmount: number) => ({
  type: 'centPrecision' as const,
  currencyCode: 'USD',
  centAmount,
  fractionDigits: 2,
})

const image = (name: string, label?: string) => ({
  url: `https://images.fake.commercetools.test/${name}.png`,
  dimensions: { w: 800, h: 800 },
  ...(label && { label }),
})

const root = {
  id: 'cat-root',
  name: { 'en-US': 'Clothing', 'de-DE': 'Kleidung' } as Localized,
  slug: { 'en-US': 'clothing', 'de-DE': 'kleidung' } as Localized,
  ancestors: [],
}
const shirts = {
  id: 'cat-shirts',
  name: { 'en-US': 'Shirts', 'de-DE': 'Hemden' } as Localized,
  slug: { 'en-US': 'shirts', 'de-DE': 'hemden' } as Localized,
  parent: { typeId: 'category', id: root.id },
  ancestors: [{ typeId: 'category', id: root.id }],
}
const CATEGORIES = [root, shirts]
type FakeCategory = (typeof CATEGORIES)[number]

type FakeAttribute = { name: string; value: unknown }

/** Shirt `n`; its master variant has the first SKU, each further one a variant */
const product = (n: number, skus = [`SKU-${n}`]) => {
  const price = { id: `price-${n}`, value: money(1000 * n) }
  const variant = (sku: string, i: number) => ({
    id: i + 1,
    sku,
    price,
    prices: [price],
    attributes: [] as FakeAttribute[],
    images: [image(`shirt-${n}`)],
    availability: undefined as { availableQuantity: number } | undefined,
  })
  return {
    id: `prod-${n}`,
    attributes: undefined as FakeAttribute[] | undefined,
    productType: undefined as object | undefined,
    createdAt: '2026-01-01T00:00:00.000Z',
    name: { 'en-US': `Shirt ${n}`, 'de-DE': `Hemd ${n}` } as Localized,
    slug: { 'en-US': `shirt-${n}`, 'de-DE': `hemd-${n}` } as Localized,
    description: {
      'en-US': `Shirt ${n} description`,
      'de-DE': `Hemd ${n} Beschreibung`,
    },
    metaTitle: { 'en-US': `Shirt ${n} title`, 'de-DE': `Hemd ${n} Titel` },
    metaDescription: {
      'en-US': `Shirt ${n} meta description`,
      'de-DE': `Hemd ${n} Meta-Beschreibung`,
    },
    categories: [{ typeId: 'category', id: shirts.id, obj: shirts }],
    masterVariant: variant(skus[0]!, 0),
    variants: skus.slice(1).map((sku, i) => variant(sku, i + 1)),
  }
}
export type FakeProduct = ReturnType<typeof product>

interface TailoringData {
  name?: Localized
  description?: Localized
  slug?: Localized
  metaTitle?: Localized
  metaDescription?: Localized
  variants: { id: number; images?: unknown[] }[]
  attributes: unknown[]
}

const tailoring = (
  id: string,
  store: string,
  productId: string,
  published: boolean,
  current: TailoringData,
  staged: TailoringData = current
) => ({
  id,
  version: 1,
  key: id,
  createdAt: '2026-01-02T00:00:00.000Z',
  lastModifiedAt: '2026-01-02T00:00:00.000Z',
  store: { typeId: 'store', key: store },
  product: { typeId: 'product', id: productId },
  published,
  hasStagedChanges: staged !== current,
  current,
  staged,
})
type FakeTailoring = ReturnType<typeof tailoring>

/** Shirt 2 in the en-US store: name, slug, meta and images tailored, the description not */
const PUBLISHED_US = {
  name: { 'en-US': 'Tailored Shirt 2' },
  slug: { 'en-US': 'tailored-shirt-2' },
  metaTitle: { 'en-US': 'Tailored Shirt 2 title' },
  metaDescription: { 'en-US': 'Tailored Shirt 2 meta description' },
  variants: [
    {
      id: 1,
      images: [
        image('tailored-shirt-2', 'Tailored Shirt 2 front'),
        image('tailored-shirt-2-back'),
      ],
    },
  ],
  attributes: [],
}
/** Shirt 1 in the en-US store: only the description tailored */
const DESCRIPTION_US = {
  description: { 'en-US': 'Tailored Shirt 1 description' },
  variants: [],
  attributes: [],
}
/** Shirt 1 in the de-DE store: every field tailored, never published */
const UNPUBLISHED_DE = {
  name: { 'de-DE': 'Unveröffentlichtes Hemd 1' },
  description: { 'de-DE': 'Unveröffentlichte Beschreibung' },
  slug: { 'de-DE': 'unveroeffentlichtes-hemd-1' },
  metaTitle: { 'de-DE': 'Unveröffentlichter Titel' },
  metaDescription: { 'de-DE': 'Unveröffentlichte Meta-Beschreibung' },
  variants: [{ id: 1, images: [image('unveroeffentlichtes-hemd-1')] }],
  attributes: [],
}
const TAILORINGS = [
  tailoring(
    'tailoring-us-1',
    FAKE_STORES['en-US'],
    'prod-1',
    true,
    DESCRIPTION_US
  ),
  tailoring(
    'tailoring-us-2',
    FAKE_STORES['en-US'],
    'prod-2',
    true,
    PUBLISHED_US,
    { ...PUBLISHED_US, name: { 'en-US': 'Staged Shirt 2' } }
  ),
  tailoring(
    'tailoring-de-1',
    FAKE_STORES['de-DE'],
    'prod-1',
    false,
    UNPUBLISHED_DE
  ),
]

type VariantSelection = {
  type: 'includeOnly' | 'includeAllExcept'
  skus: string[]
}

/** A Product Selection: its mode and the products assigned to it */
export interface FakeSelection {
  id: string
  mode: 'Individual' | 'IndividualExclusion'
  assignments: {
    productId: string
    variantSelection?: VariantSelection
    variantExclusion?: { skus: string[] }
  }[]
}

/** A Store and its Product Selections */
export interface FakeStore {
  id: string
  key: string
  selections: { selection: FakeSelection; active: boolean }[]
  /** The distribution channel its prices come from */
  channel?: string
  /** Its read fails with this status: 500 a platform failure, 404 a store that no longer exists */
  failsWith?: 404 | 500
}

/** Signs in with any password; the groups are the ids of its assignments */
export interface FakeCustomer {
  id: string
  email: string
  groups: string[]
}

/** A cart discount on the total, limited to the customers assigned to `group` */
export interface FakeGroupDiscount {
  id: string
  name: Localized
  centAmount: number
  group: string
}

/** What the fake project holds; a store it does not hold is read as one without selections */
export interface FakeWorld {
  categories: FakeCategory[]
  products: FakeProduct[]
  tailorings: FakeTailoring[]
  stores: FakeStore[]
  customers?: FakeCustomer[]
  groupDiscount?: FakeGroupDiscount
  /** The catalog model: `Modular` answers products without their variants, which are resources of their own */
  model?: 'Modular'
}

/** Three shirts with their tailorings in the FAKE_STORES, no store with selections: what the contract reads */
export const DEFAULT_WORLD: FakeWorld = {
  categories: CATEGORIES,
  products: [1, 2, 3].map((n) => product(n)),
  tailorings: TAILORINGS,
  stores: [],
}

/** The en-US name and slug in de-DE too, so a de-DE shopper finds the same words */
const inLanguages = <T extends { name: Localized; slug: Localized }>(
  item: T
): T => ({
  ...item,
  name: { ...item.name, 'de-DE': item.name['en-US']! },
  slug: { ...item.slug, 'de-DE': item.slug['en-US']! },
})

/** Shirt 1 in sizes (SKU-1-S, SKU-1-M, SKU-1-L), shirts 2 and 3, named alike in en-US and de-DE, and these stores */
export function assortmentWorld(...stores: FakeStore[]): FakeWorld {
  return {
    categories: CATEGORIES.map(inLanguages),
    products: [
      product(1, ['SKU-1-S', 'SKU-1-M', 'SKU-1-L']),
      product(2),
      product(3),
    ].map(inLanguages),
    tailorings: [],
    stores,
  }
}

const skusOf = (p: FakeProduct) => [
  p.masterVariant.sku,
  ...p.variants.map((v) => v.sku),
]

const selects = (selection: VariantSelection | undefined, sku: string) =>
  !selection ||
  (selection.type === 'includeOnly') === selection.skus.includes(sku)

/** The SKUs of `product` the store offers, by commercetools' Store assortment rules */
export function offeredSkus(store: FakeStore, product: FakeProduct): string[] {
  const skus = skusOf(product)
  if (store.selections.length === 0) {
    return skus
  }
  const active = store.selections.filter((s) => s.active)
  if (active.length === 0) {
    return store.selections.some((s) => s.selection.mode === 'Individual')
      ? []
      : skus
  }
  const assigned = (mode: FakeSelection['mode']) =>
    active
      .filter((s) => s.selection.mode === mode)
      .flatMap((s) => s.selection.assignments)
      .filter((a) => a.productId === product.id)
  const hasInclusion = active.some((s) => s.selection.mode === 'Individual')
  const inclusions = assigned('Individual')
  const exclusions = assigned('IndividualExclusion')
  return skus.filter(
    (sku) =>
      (!hasInclusion ||
        inclusions.some((a) => selects(a.variantSelection, sku))) &&
      !exclusions.some(
        (a) => !a.variantExclusion || a.variantExclusion.skus.includes(sku)
      )
  )
}

/** One request the fake got: method, path after the project key with its query, and JSON body */
export interface FakeRequest {
  method: string
  path: string
  body?: unknown
  /** The customer whose token it carried; none for a guest's or the project's */
  customerId?: string
}

/** An answer of the API other than 200: its status, error code and message */
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code = 'ResourceNotFound',
    message = `${status} ${code}`
  ) {
    super(message)
  }
}

const quoted = (text: string) =>
  [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]!)

const unexpected = (method: string, url: URL, why = '') =>
  new Error(
    `fake commercetools: no answer for ${method} ${url.pathname}${url.search}${why && ` (${why})`}`
  )

const LIMIT = { default: 20, max: 500 }

/** The predicates a ProductTailoring query accepts that the fake knows; a field the API refuses answers 400 */
function tailoringTerm(term: string): (t: FakeTailoring) => boolean {
  const published = /^published\s*=\s*(true|false)$/.exec(term)
  if (published) {
    return (t) => t.published === (published[1] === 'true')
  }
  const productIn = /^product\(\s*id\s+in\s*\((.*)\)\s*\)$/.exec(term)
  if (productIn) {
    const ids = quoted(productIn[1]!)
    return (t) => ids.includes(t.product.id)
  }
  const productIs = /^product\(\s*id\s*=\s*"([^"]*)"\s*\)$/.exec(term)
  if (productIs) {
    return (t) => t.product.id === productIs[1]
  }
  const after = /^id\s*>\s*"([^"]*)"$/.exec(term)
  if (after) {
    return (t) => t.id > after[1]!
  }
  if (/^(current|staged|slug|name)\b/.test(term)) {
    throw new ApiError(
      400,
      'InvalidInput',
      `Malformed parameter: where: Unknown field '${term.split(/[\s(]/)[0]}'.`
    )
  }
  throw new Error(`fake commercetools: unknown tailoring predicate: ${term}`)
}

/** `slug(en-US="x")`, `id="x"` or `id in ("x", "y")`; none lists every product */
function projectionFilter(
  where: string
): ((p: FakeProduct) => boolean) | undefined {
  if (!where) {
    return () => true
  }
  const slug = /^slug\(([^=\s]+)\s*=\s*"([^"]*)"\)$/.exec(where)
  if (slug) {
    const [, language, value] = slug
    return (p) => p.slug[language!] === value
  }
  const id = /^id\s*=\s*"([^"]*)"$/.exec(where)
  if (id) {
    return (p) => p.id === id[1]
  }
  const ids = /^id\s+in\s*\((.*)\)$/.exec(where)
  if (ids) {
    const listed = quoted(ids[1]!)
    return (p) => listed.includes(p.id)
  }
  return undefined
}

/** `product(id in ("x"))`, optionally `and variantId in (1, 2)`: the variant projections it asks for */
function variantProjections(world: FakeWorld, where: string) {
  const known =
    /^product\(id in \((.*?)\)\)(?: and variantId in \(([\d, ]+)\))?$/.exec(
      where
    )
  if (!known) {
    throw new Error(`fake commercetools: unknown variant predicate: ${where}`)
  }
  const ids = quoted(known[1]!)
  const numbers = known[2]?.split(', ').map(Number)
  return world.products
    .filter((p) => ids.includes(p.id))
    .flatMap((p) =>
      [p.masterVariant, ...p.variants]
        .filter(Boolean)
        .map(({ id, sku, price, images, attributes }, i) => ({
          variantId: id,
          product: { typeId: 'product', id: p.id },
          default: i === 0,
          attributes: [...(p.attributes ?? []), ...attributes],
          sku,
          price,
          images,
        }))
    )
    .filter((v) => !numbers || numbers.includes(v.variantId))
}

/** Carts, or one by id: the project's or the shopper's, of a Store or of the whole project */
const CARTS = /^(?:\/in-store\/key=([^/]+))?\/(?:me\/)?carts(?:\/([^/]+))?$/

type Query = Record<string, unknown>
type Cart = {
  /** The key of the Store it was made in; none for one made through the project's own carts */
  store?: string
  version: number
  currency: string
  anonymousId?: string
  customerId?: string
}

/** The world's API: answers by method and path (after the project key), keeping the carts it creates */
function api(world: FakeWorld) {
  const carts = new Map<string, Cart>()
  const store = (key: string) => world.stores.find((s) => s.key === key)
  const offeredIn = (s: FakeStore | undefined, p: FakeProduct) =>
    !!s && offeredSkus(s, p).length > 0
  const modular = world.model === 'Modular'
  /** The product as its projection has it; the documentation has a Modular one's master variant omitted and empty */
  const asRead = ({ masterVariant, variants, ...p }: FakeProduct) =>
    !modular
      ? { ...p, masterVariant, variants }
      : { ...p, variants: [], ...(p.id !== 'prod-1' && { masterVariant: {} }) }
  const productById = (id: string) => world.products.find((p) => p.id === id)

  /** Name criteria (prefix, wildcard) on the product's name; it has no search keywords */
  const nameMatches = (criterion: Query, p: FakeProduct, prefix: boolean) => {
    const { field, value, language } = criterion
    if (field !== 'name') {
      return false
    }
    const name = (p.name[String(language)] ?? '').toLowerCase()
    const text = String(value).toLowerCase()
    if (prefix) {
      return name.startsWith(text)
    }
    const pattern = text.split('*').map((s) => s.replace(/\W/g, '\\$&'))
    return new RegExp(`^${pattern.join('.*')}$`).test(name)
  }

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
      switch (field) {
        case 'stores':
          return wanted.some((id) =>
            offeredIn(
              world.stores.find((s) => s.id === id),
              p
            )
          )
        case 'id':
          return wanted.includes(p.id)
        case 'categoriesSubTree':
        case 'categories':
          return p.categories.some(
            (c) =>
              wanted.includes(c.id) ||
              c.obj.ancestors.some((a) => wanted.includes(a.id))
          )
      }
    }
    if (query.prefix) {
      return nameMatches(query.prefix as Query, p, true)
    }
    if (query.wildcard) {
      return nameMatches(query.wildcard as Query, p, false)
    }
    if (
      (query.exists as Query | undefined)?.field ===
      'variants.prices.discounted'
    ) {
      return false
    }
    throw new Error(
      `fake commercetools: no Product Search criterion ${JSON.stringify(query)}`
    )
  }

  const tailorings = (method: string, url: URL, storeKey: string) => {
    const params = url.searchParams
    const known = new Set(['where', 'sort', 'limit', 'offset', 'withTotal'])
    const unknown = [...params.keys()].filter((key) => !known.has(key))
    if (unknown.length) {
      throw unexpected(method, url, `unknown parameter ${unknown.join(', ')}`)
    }
    const sort = params.getAll('sort')
    if (sort.some((s) => s !== 'id asc')) {
      throw unexpected(method, url, 'the fake sorts by id asc only')
    }
    const limit = Number(params.get('limit') ?? LIMIT.default)
    const offset = Number(params.get('offset') ?? 0)
    if (!(limit >= 0 && limit <= LIMIT.max)) {
      throw new ApiError(
        400,
        'InvalidInput',
        `Malformed parameter: limit: ${limit}`
      )
    }
    const terms = params
      .getAll('where')
      .flatMap((where) => where.split(/\s+and\s+/i))
      .map((term) => tailoringTerm(term.trim()))
    const found = world.tailorings.filter(
      (t) => t.store.key === storeKey && terms.every((matches) => matches(t))
    )
    if (sort.length) {
      found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }
    const results = found.slice(offset, offset + limit)
    return {
      limit,
      offset,
      count: results.length,
      ...(params.get('withTotal') !== 'false' && { total: found.length }),
      results,
    }
  }

  const cart = (id: string) => {
    const found = carts.get(id)
    if (!found) {
      throw new ApiError(404)
    }
    return {
      id,
      ...(found.store && { store: { typeId: 'store', key: found.store } }),
      version: found.version,
      anonymousId: found.anonymousId,
      customerId: found.customerId,
      lineItems: [],
      totalPrice: {
        centAmount: 0,
        currencyCode: found.currency,
        fractionDigits: 2,
      },
    }
  }

  return (method: string, path: string, url: URL, body: unknown): unknown => {
    const where = url.searchParams.get('where') ?? ''
    if (method === 'GET' && path === '/categories') {
      const slug = /^slug\(([^=]+)="([^"]*)"\)$/.exec(where)
      return {
        results: slug
          ? world.categories.filter((c) => c.slug[slug[1]!] === slug[2])
          : world.categories,
      }
    }
    if (method === 'GET' && path.startsWith('/stores/key=')) {
      const key = decodeURIComponent(path.slice('/stores/key='.length))
      const found = store(key)
      if (found?.failsWith) {
        throw new ApiError(
          found.failsWith,
          found.failsWith === 404 ? 'ResourceNotFound' : 'General'
        )
      }
      return {
        ...(found && { id: found.id }),
        key,
        countries: [{ code: 'US' }],
        ...(found && {
          distributionChannels: found.channel ? [{ id: found.channel }] : [],
          productSelections: found.selections.map(({ selection, active }) => ({
            productSelection: {
              typeId: 'product-selection',
              id: selection.id,
              obj: { id: selection.id, mode: selection.mode },
            },
            active,
          })),
        }),
      }
    }
    if (method === 'GET' && path === '') {
      return { key: 'fake-project', countries: ['US'] }
    }
    if (method === 'GET' && path === '/product-types') {
      return { results: [] }
    }
    if (method === 'POST' && path === '/products/search') {
      const {
        query,
        limit = 20,
        offset = 0,
      } = body as {
        query?: Query
        limit?: number
        offset?: number
      }
      const found = world.products.filter((p) => !query || matches(query, p))
      return {
        results: found.slice(offset, offset + limit).map(({ id }) => ({ id })),
        total: found.length,
        facets: [],
      }
    }
    if (method === 'GET' && path === '/product-projections') {
      const filter = projectionFilter(where)
      if (!filter) {
        throw unexpected(method, url, 'unknown predicate')
      }
      return { results: world.products.filter(filter).map(asRead) }
    }
    let match = /^\/product-projections\/([^/]+)$/.exec(path)
    if (method === 'GET' && match) {
      const found = productById(decodeURIComponent(match[1]!))
      if (!found) {
        throw new ApiError(404)
      }
      return asRead(found)
    }
    if (method === 'GET' && path === '/variant-projections') {
      const { searchParams: params } = url
      const limit = Number(params.get('limit'))
      const offset = Number(params.get('offset'))
      // The documentation names no other field to sort by
      const sorted = params.get('sort') === 'id asc'
      if (!modular || limit > LIMIT.max || offset > 10_000 || !sorted) {
        throw unexpected(method, url)
      }
      const found = variantProjections(world, where)
      // An order by id says nothing about the numbers: here, the highest come first
      found.sort((a, b) => b.variantId - a.variantId)
      const priced = params.has('priceCurrency')
      return {
        limit,
        offset,
        // "limited to the maximum `offset` when the results are filtered"
        total: Math.min(found.length, 10_000),
        results: found
          .slice(offset, offset + limit)
          .map(({ price, ...v }) => (priced ? { ...v, price } : v)),
      }
    }
    if (method === 'GET' && path === '/inventory') {
      const skus = quoted(where)
      return {
        results: world.products
          .flatMap((p) => [p.masterVariant, ...p.variants])
          .filter((v) => skus.includes(v.sku) && v.availability)
          .map((v) => ({ sku: v.sku, ...v.availability })),
      }
    }
    match = /^\/in-store\/key=([^/]+)\/product-tailoring$/.exec(path)
    if (method === 'GET' && match) {
      return tailorings(method, url, decodeURIComponent(match[1]!))
    }
    match = /^\/in-store\/key=([^/]+)\/product-projections\/([^/]+)$/.exec(path)
    if (method === 'HEAD' && match) {
      const found = productById(decodeURIComponent(match[2]!))
      if (!found || !offeredIn(store(decodeURIComponent(match[1]!)), found)) {
        throw new ApiError(404)
      }
      return undefined
    }
    match = /^\/in-store\/key=([^/]+)\/product-selection-assignments$/.exec(
      path
    )
    if (method === 'GET' && match) {
      const [productId] = quoted(where)
      return {
        results: (store(decodeURIComponent(match[1]!))?.selections ?? [])
          .filter((s) => s.active)
          .flatMap(({ selection }) =>
            selection.assignments
              .filter((a) => a.productId === productId)
              .map(({ productId: id, ...variants }) => ({
                product: { typeId: 'product', id },
                productSelection: {
                  typeId: 'product-selection',
                  id: selection.id,
                },
                ...variants,
              }))
          ),
      }
    }
    // `/me/carts` with a sign-in integration, `/carts` with the owner in the draft without one; both also in a Store
    match = CARTS.exec(path)
    if (match && (method === 'GET' || method === 'POST')) {
      const [, inStore, id] = match
      if (id) {
        const answer = cart(id)
        // As commercetools: a Store's carts hold none of another Store, nor one without a Store
        if (inStore && carts.get(id)!.store !== inStore) {
          throw new ApiError(404)
        }
        if (method === 'POST') {
          carts.get(id)!.version += 1
          answer.version += 1
        }
        return answer
      }
      if (method === 'GET') {
        const ids = [...carts.keys()].reverse()
        return {
          results: ids
            .filter((key) => !inStore || carts.get(key)!.store === inStore)
            .map(cart),
        }
      }
      const { currency, anonymousId, customerId } = body as Cart
      const created = `cart-${carts.size + 1}`
      carts.set(created, {
        store: inStore,
        version: 1,
        currency,
        anonymousId,
        customerId,
      })
      return cart(created)
    }
    throw unexpected(method, url)
  }
}

const IN_STORE = /^\/in-store\/key=[^/]+/

/** What the BFF reads with a customer's token, by path without its Store: the customer, no cart yet, an empty wishlist */
const customerReads = (customer: FakeCustomer): Record<string, unknown> => ({
  '/me': {
    id: customer.id,
    email: customer.email,
    version: 1,
    isEmailVerified: true,
    customerGroupAssignments: customer.groups.map((id) => ({
      customerGroup: { typeId: 'customer-group', id },
    })),
  },
  '/me/carts': { results: [] },
  '/me/shopping-lists': {
    results: [{ id: 'list-1', version: 1, lineItems: [] }],
  },
})

/** The group's discount on a cart of `customer`, as commercetools answers it: its name only when expanded */
const groupDiscountOf = (
  { groupDiscount: discount }: FakeWorld,
  customer: FakeCustomer | undefined,
  url: URL
) => {
  if (!discount || !customer?.groups.includes(discount.group)) {
    return {}
  }
  const { id, name, centAmount } = discount
  const discountedAmount = money(centAmount)
  const path = 'discountOnTotalPrice.includedDiscounts[*].discount'
  const obj = url.searchParams.getAll('expand').includes(path) && { name }
  const reference = { typeId: 'cart-discount', id, ...(obj && { obj }) }
  const includedDiscounts = [{ discount: reference, discountedAmount }]
  return { discountOnTotalPrice: { discountedAmount, includedDiscounts } }
}

const statusOf = (method: string, path: string) =>
  method === 'POST' && path.endsWith('/carts') ? 201 : 200

const token = (access: string) =>
  Response.json({
    access_token: access,
    refresh_token: `${access}-refresh`,
    token_type: 'Bearer',
    expires_in: 3600,
    scope: '',
  })

/** The fake as a `fetch` over `world`, and the requests it got (the token exchange left out) */
export function fakeCommercetools(world: FakeWorld = DEFAULT_WORLD) {
  const answer = api(world)
  const requests: FakeRequest[] = []
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.pathname.endsWith('/oauth/token')) {
      return token('fake-token')
    }
    if (url.pathname.endsWith('/anonymous/token')) {
      return token(`fake-anonymous-${requests.length}`)
    }
    const text = await request.text()
    if (url.pathname.endsWith('/customers/token')) {
      const email = new URLSearchParams(text).get('username')
      const { id } = world.customers!.find((c) => c.email === email)!
      return token(`fake-customer-${id}`)
    }
    const bearer = request.headers.get('authorization')
    const customer = world.customers?.find(
      ({ id }) => bearer === `Bearer fake-customer-${id}`
    )
    const body = text ? (JSON.parse(text) as unknown) : undefined
    // drop the project key
    const path = url.pathname.replace(/^\/[^/]+/, '')
    requests.push({
      method: request.method,
      path: path + url.search,
      body,
      customerId: customer?.id,
    })
    try {
      const found = (request.method === 'GET' &&
        customer &&
        customerReads(customer)[path.replace(IN_STORE, '')]) || {
        ...(answer(request.method, path, url, body) as object),
        ...(CARTS.test(path) && groupDiscountOf(world, customer, url)),
      }
      return request.method === 'HEAD'
        ? new Response(null, { status: 200 })
        : Response.json(found, { status: statusOf(request.method, path) })
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error
      }
      return request.method === 'HEAD'
        ? new Response(null, { status: error.status })
        : Response.json(
            {
              statusCode: error.status,
              message: error.message,
              errors: [{ code: error.code, message: error.message }],
            },
            { status: error.status }
          )
    }
  }
  return { fetch, requests }
}

/** The fake over the default world, as the contract and the tailoring tests read it */
export const fakeCommercetoolsFetch: typeof fetch = (input, init) =>
  fakeCommercetools().fetch(input, init)

/** The fake over HTTP on 127.0.0.1, one origin for the auth and the API host; a request it cannot answer gets 501 */
export async function serveFakeCommercetools(world: FakeWorld) {
  const fake = fakeCommercetools(world)
  /** Requests the fake could not answer */
  const unmatched: FakeRequest[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      fake
        .fetch(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers: {
            'content-type': req.headers['content-type'] ?? '',
            'authorization': req.headers.authorization ?? '',
          },
          ...(body.length ? { body } : {}),
        })
        .catch((error: unknown) => {
          const path = (req.url ?? '').replace(/^\/[^/]+/, '')
          unmatched.push({ method: req.method ?? '', path })
          return Response.json({ message: String(error) }, { status: 501 })
        })
        .then(async (response) => {
          res.writeHead(response.status, {
            'Content-Type': 'application/json',
          })
          res.end(Buffer.from(await response.arrayBuffer()))
        })
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    requests: fake.requests,
    unmatched,
    close: () => new Promise<void>((done) => server.close(() => done())),
  }
}

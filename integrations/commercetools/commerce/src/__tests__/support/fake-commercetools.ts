// A fake commercetools API over a small synthetic world (catalog, stores, carts); an unexpected request fails loudly
import http from 'node:http'
import type { AddressInfo } from 'node:net'

/** The environment the fake answers under */
export const FAKE_ENV: Record<string, string> = {
  COMMERCETOOLS_PROJECT_KEY: 'fake-project',
  COMMERCETOOLS_CLIENT_ID: 'fake-client',
  COMMERCETOOLS_CLIENT_SECRET: 'fake-secret',
  COMMERCETOOLS_API_URL: 'https://api.fake.commercetools.test',
  COMMERCETOOLS_AUTH_URL: 'https://auth.fake.commercetools.test',
  COMMERCETOOLS_STORE_KEYS: 'en-US:fake-store,de-DE:fake-store',
}

type Localized = Record<string, string>

const money = (centAmount: number) => ({
  type: 'centPrecision' as const,
  currencyCode: 'USD',
  centAmount,
  fractionDigits: 2,
})

const root = {
  id: 'cat-root',
  name: { 'en-US': 'Clothing' } as Localized,
  slug: { 'en-US': 'clothing' } as Localized,
  ancestors: [],
}
const shirts = {
  id: 'cat-shirts',
  name: { 'en-US': 'Shirts' } as Localized,
  slug: { 'en-US': 'shirts' } as Localized,
  parent: { typeId: 'category', id: root.id },
  ancestors: [{ typeId: 'category', id: root.id }],
}
const CATEGORIES = [root, shirts]
type FakeCategory = (typeof CATEGORIES)[number]

/** Shirt `n`; its master variant has the first SKU, each further one a variant */
const product = (n: number, skus = [`SKU-${n}`]) => {
  const price = { id: `price-${n}`, value: money(1000 * n) }
  const variant = (sku: string, i: number) => ({
    id: i + 1,
    sku,
    price,
    prices: [price],
    attributes: [],
    images: [],
  })
  return {
    id: `prod-${n}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    name: { 'en-US': `Shirt ${n}` } as Localized,
    slug: { 'en-US': `shirt-${n}` } as Localized,
    categories: [{ typeId: 'category', id: shirts.id, obj: shirts }],
    masterVariant: variant(skus[0]!, 0),
    variants: skus.slice(1).map((sku, i) => variant(sku, i + 1)),
  }
}
export type FakeProduct = ReturnType<typeof product>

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
  /** Its read fails with this status: 500 a platform failure, 404 a store that no longer exists */
  failsWith?: 404 | 500
}

/** What the fake project holds; a store it does not hold is read as one without selections */
export interface FakeWorld {
  categories: FakeCategory[]
  products: FakeProduct[]
  stores: FakeStore[]
}

/** The catalog the commerce contract reads: three shirts, no store with selections */
export const DEFAULT_WORLD: FakeWorld = {
  categories: CATEGORIES,
  products: [1, 2, 3].map((n) => product(n)),
  stores: [],
}

const inLanguages = <T extends { name: Localized; slug: Localized }>(
  item: T
): T => ({
  ...item,
  name: { ...item.name, 'de-DE': item.name['en-US']! },
  slug: { ...item.slug, 'de-DE': item.slug['en-US']! },
})

/** Shirt 1 in sizes (SKU-1-S, SKU-1-M, SKU-1-L), shirts 2 and 3, in en-US and de-DE, and these stores */
export function assortmentWorld(...stores: FakeStore[]): FakeWorld {
  return {
    categories: CATEGORIES.map(inLanguages),
    products: [
      product(1, ['SKU-1-S', 'SKU-1-M', 'SKU-1-L']),
      product(2),
      product(3),
    ].map(inLanguages),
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
}

/** An answer of the API other than 200 */
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code = 'ResourceNotFound'
  ) {
    super(`${status} ${code}`)
  }
}

const quoted = (text: string) =>
  [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1])

type Query = Record<string, unknown>
type Cart = {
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
  const productById = (id: string) => world.products.find((p) => p.id === id)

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
    if (query.wildcard) {
      const { value, language } = query.wildcard as Query
      const pattern = String(value)
        .split('*')
        .map((s) => s.replace(/\W/g, '\\$&'))
      return new RegExp(`^${pattern.join('.*')}$`, 'i').test(
        p.name[String(language)] ?? ''
      )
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

  const cart = (id: string) => {
    const found = carts.get(id)
    if (!found) {
      throw new ApiError(404)
    }
    return {
      id,
      version: found.version,
      anonymousId: found.anonymousId,
      customerId: found.customerId,
      lineItems: [],
      totalPrice: { centAmount: 0, currencyCode: found.currency },
    }
  }

  return (method: string, path: string, url: URL, body: unknown): unknown => {
    const where = url.searchParams.get('where') ?? ''
    const slugWhere = /^slug\(([^=]+)="([^"]*)"\)$/.exec(where)
    if (method === 'GET' && path === '/categories') {
      return {
        results: slugWhere
          ? world.categories.filter(
              (c) => c.slug[slugWhere[1]!] === slugWhere[2]
            )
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
          distributionChannels: [],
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
      const ids = slugWhere ? [] : quoted(where)
      return {
        results: world.products.filter((p) =>
          slugWhere
            ? p.slug[slugWhere[1]!] === slugWhere[2]
            : ids.includes(p.id)
        ),
      }
    }
    let match = /^\/product-projections\/([^/]+)$/.exec(path)
    if (method === 'GET' && match) {
      const found = productById(decodeURIComponent(match[1]!))
      if (!found) {
        throw new ApiError(404)
      }
      return found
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
    // `/me/carts` with a sign-in integration, `/carts` with the owner in the draft without one
    if (method === 'POST' && /^\/(me\/)?carts$/.test(path)) {
      const { currency, anonymousId, customerId } = body as Cart
      const id = `cart-${carts.size + 1}`
      carts.set(id, { version: 1, currency, anonymousId, customerId })
      return cart(id)
    }
    match = /^\/(?:me\/)?carts\/([^/]+)$/.exec(path)
    if (match && (method === 'GET' || method === 'POST')) {
      const answer = cart(match[1]!)
      if (method === 'POST') {
        carts.get(match[1]!)!.version += 1
        answer.version += 1
      }
      return answer
    }
    throw new Error(
      `fake commercetools: no answer for ${method} ${url.pathname}${url.search}`
    )
  }
}

const statusOf = (method: string, path: string) =>
  method === 'POST' && /^\/(me\/)?carts$/.test(path) ? 201 : 200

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
    const body = text ? (JSON.parse(text) as unknown) : undefined
    // drop the project key
    const path = url.pathname.replace(/^\/[^/]+/, '')
    requests.push({ method: request.method, path: path + url.search, body })
    try {
      const found = answer(request.method, path, url, body)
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
              errors: [{ code: error.code }],
            },
            { status: error.status }
          )
    }
  }
  return { fetch, requests }
}

/** The fake over the default catalog, as the commerce contract reads it */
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
          headers: { 'content-type': req.headers['content-type'] ?? '' },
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

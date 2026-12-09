// A fake commercetools API over a small synthetic catalog; an unexpected request fails loudly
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
  name: { 'en-US': 'Clothing', 'de-DE': 'Kleidung' },
  slug: { 'en-US': 'clothing', 'de-DE': 'kleidung' },
  ancestors: [],
}
const shirts = {
  id: 'cat-shirts',
  name: { 'en-US': 'Shirts', 'de-DE': 'Hemden' },
  slug: { 'en-US': 'shirts', 'de-DE': 'hemden' },
  parent: { typeId: 'category', id: root.id },
  ancestors: [{ typeId: 'category', id: root.id }],
}
const CATEGORIES = [root, shirts]

const product = (n: number) => {
  const price = { id: `price-${n}`, value: money(1000 * n) }
  return {
    id: `prod-${n}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    name: { 'en-US': `Shirt ${n}`, 'de-DE': `Hemd ${n}` },
    slug: { 'en-US': `shirt-${n}`, 'de-DE': `hemd-${n}` },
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
    masterVariant: {
      id: 1,
      sku: `SKU-${n}`,
      price,
      prices: [price],
      attributes: [],
      images: [image(`shirt-${n}`)],
    },
    variants: [],
  }
}
const PRODUCTS = [1, 2, 3].map(product)

type LocalizedString = Record<string, string>
interface TailoringData {
  name?: LocalizedString
  description?: LocalizedString
  slug?: LocalizedString
  metaTitle?: LocalizedString
  metaDescription?: LocalizedString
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
type Tailoring = (typeof TAILORINGS)[number]

/** An error answer of the API, as a status and the platform's error body */
class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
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
function tailoringTerm(term: string): (t: Tailoring) => boolean {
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
      `Malformed parameter: where: Unknown field '${term.split(/[\s(]/)[0]}'.`
    )
  }
  throw new Error(`fake commercetools: unknown tailoring predicate: ${term}`)
}

function productTailorings(method: string, url: URL, storeKey: string) {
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
    throw new ApiError(400, `Malformed parameter: limit: ${limit}`)
  }
  const terms = params
    .getAll('where')
    .flatMap((where) => where.split(/\s+and\s+/i))
    .map((term) => tailoringTerm(term.trim()))
  const found = TAILORINGS.filter(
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

/** `slug(en-US="x")`, `id="x"` or `id in ("x", "y")`; none lists every product */
function projectionFilter(
  where: string
): ((p: (typeof PRODUCTS)[number]) => boolean) | undefined {
  if (!where) {
    return () => true
  }
  const slug = /^slug\(([^=\s]+)\s*=\s*"([^"]*)"\)$/.exec(where)
  if (slug) {
    const [, language, value] = slug
    return (p) => p.slug[language as keyof typeof p.slug] === value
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

function answer(method: string, url: URL, body: unknown): unknown {
  const path = url.pathname.replace(/^\/[^/]+/, '') // drop the project key
  const where = url.searchParams.get('where') ?? ''
  if (method === 'GET' && path === '/categories') {
    const slug = /^slug\(([^=]+)="([^"]*)"\)$/.exec(where)
    return {
      results: slug
        ? CATEGORIES.filter(
            (c) => c.slug[slug[1] as keyof typeof c.slug] === slug[2]
          )
        : CATEGORIES,
    }
  }
  if (method === 'GET' && path.startsWith('/stores/key=')) {
    return {
      key: path.slice('/stores/key='.length),
      countries: [{ code: 'US' }],
    }
  }
  if (method === 'GET' && path === '') {
    return { key: 'fake-project', countries: ['US'] }
  }
  if (method === 'GET' && path === '/product-types') {
    return { results: [] }
  }
  if (method === 'POST' && path === '/products/search') {
    const { limit = 20, offset = 0 } = body as {
      limit?: number
      offset?: number
    }
    return {
      results: PRODUCTS.slice(offset, offset + limit).map(({ id }) => ({ id })),
      total: PRODUCTS.length,
      facets: [],
    }
  }
  if (method === 'GET' && path === '/product-projections') {
    const filter = projectionFilter(where)
    if (!filter) {
      throw unexpected(method, url, 'unknown predicate')
    }
    return { results: PRODUCTS.filter(filter) }
  }
  const inStore = /^\/in-store\/key=([^/]+)\/product-tailoring$/.exec(path)
  if (method === 'GET' && inStore) {
    return productTailorings(method, url, decodeURIComponent(inStore[1]!))
  }
  throw unexpected(method, url)
}

export const fakeCommercetoolsFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.pathname.endsWith('/oauth/token')) {
    return Response.json({
      access_token: 'fake-token',
      token_type: 'Bearer',
      expires_in: 3600,
      scope: '',
    })
  }
  const text = await request.text()
  try {
    return Response.json(
      answer(request.method, url, text ? JSON.parse(text) : undefined)
    )
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error
    }
    return Response.json(
      {
        statusCode: error.status,
        message: error.message,
        errors: [{ code: 'InvalidInput', message: error.message }],
      },
      { status: error.status }
    )
  }
}

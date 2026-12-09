/**
 * A stand-in for the commercetools HTTP API: a `fetch` that answers the token endpoint and the catalog and
 * store-config reads the commerce catalog contract makes, from a small synthetic catalog. An unexpected request fails loudly.
 */
/** The environment the fake answers under */
export const FAKE_ENV: Record<string, string> = {
  COMMERCETOOLS_PROJECT_KEY: 'fake-project',
  COMMERCETOOLS_CLIENT_ID: 'fake-client',
  COMMERCETOOLS_CLIENT_SECRET: 'fake-secret',
  COMMERCETOOLS_API_URL: 'https://api.fake.commercetools.test',
  COMMERCETOOLS_AUTH_URL: 'https://auth.fake.commercetools.test',
  COMMERCETOOLS_STORE_KEYS: 'en-US:fake-store,de-DE:fake-store',
}

const money = (centAmount: number) => ({
  type: 'centPrecision' as const,
  currencyCode: 'USD',
  centAmount,
  fractionDigits: 2,
})

const root = {
  id: 'cat-root',
  name: { 'en-US': 'Clothing' },
  slug: { 'en-US': 'clothing' },
  ancestors: [],
}
const shirts = {
  id: 'cat-shirts',
  name: { 'en-US': 'Shirts' },
  slug: { 'en-US': 'shirts' },
  parent: { typeId: 'category', id: root.id },
  ancestors: [{ typeId: 'category', id: root.id }],
}
const CATEGORIES = [root, shirts]

const product = (n: number) => {
  const price = { id: `price-${n}`, value: money(1000 * n) }
  return {
    id: `prod-${n}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    name: { 'en-US': `Shirt ${n}` },
    slug: { 'en-US': `shirt-${n}` },
    categories: [{ typeId: 'category', id: shirts.id, obj: shirts }],
    masterVariant: {
      id: 1,
      sku: `SKU-${n}`,
      price,
      prices: [price],
      attributes: [],
      images: [],
    },
    variants: [],
  }
}
const PRODUCTS = [1, 2, 3].map(product)

const quoted = (text: string) =>
  [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1])

function answer(method: string, url: URL, body: unknown): unknown {
  const path = url.pathname.replace(/^\/[^/]+/, '') // drop the project key
  const where = url.searchParams.get('where') ?? ''
  if (method === 'GET' && path === '/categories') {
    const slug = /^slug\([^=]+="([^"]*)"\)$/.exec(where)?.[1]
    return {
      results: slug
        ? CATEGORIES.filter((c) => c.slug['en-US'] === slug)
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
    const slug = /^slug\([^=]+="([^"]*)"\)$/.exec(where)?.[1]
    const ids = slug ? [] : quoted(where)
    return {
      results: PRODUCTS.filter((p) =>
        slug ? p.slug['en-US'] === slug : ids.includes(p.id)
      ),
    }
  }
  throw new Error(
    `fake commercetools: no answer for ${method} ${url.pathname}${url.search}`
  )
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
  return Response.json(
    answer(request.method, url, text ? JSON.parse(text) : undefined)
  )
}

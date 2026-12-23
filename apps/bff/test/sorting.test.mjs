// Sorting through the BFF on the mock's commerce: each offered sort comes back in the order its label says, and a
// missing, unknown, repeated or not offered `sort` falls back to the listing's default instead of failing the request.
// Best-selling: the mock's units sold (its README), on the category that lists its best-seller fixtures alone.
import { after, before, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import request from 'supertest'
import { onlyTheMock } from './support/mock-shop.mjs'

const key = () => randomBytes(32).toString('base64')
Object.assign(process.env, {
  JWT_ENCRYPTION_KEY: key(),
  JWT_SIGNING_KEY: key(),
  CSRF_TOKEN_ENCRYPTION_KEY: key(),
  CSRF_TOKEN_SIGNING_KEY: key(),
  FRONTEND_URL: 'http://localhost:3000',
  BFF_RATE_LIMIT_ENABLED: 'false',
  LOG_LEVEL: 'silent',
})

const require = createRequire(import.meta.url)
const wiring = require('@config/shop')
const {
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
  defaultSort,
} = require('@config/constants')
const CASES = onlyTheMock(wiring, ['commerce'])
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')

let app
before(async () => {
  if (CASES.skip) {
    return
  }
  app = await NestFactory.create(AppModule, { logger: false })
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

const LISTINGS = {
  collection: {
    kind: 'category',
    path: '/bff/productCollection/slug/women/page?limit=100',
    products: (body) => body.productList,
    service: 'product-collection',
    method: 'getProductCollectionPage',
    sortOf: (args) => args[3],
  },
  search: {
    kind: 'search',
    path: '/bff/productSearch?query=shirt&limit=100',
    products: (body) => body.products,
    service: 'product-search',
    method: 'searchProducts',
    sortOf: (args) => args[0].sort,
  },
}

/** The sort the BFF hands its (request-scoped) service for `query`: the mock lists best match and newest alike. */
async function sortHandedOver(listing, query) {
  const { service, method, sortOf } = LISTINGS[listing]
  const name = service.replace(/(^|-)./g, (c) => c.at(-1).toUpperCase())
  const module = await import(
    `../dist/features/${service}/${service}.service.js`
  )
  const spy = mock.method(module[`${name}Service`].prototype, method)
  try {
    await list(listing, query)
    return sortOf(spy.mock.calls[0].arguments)
  } finally {
    spy.mock.restore()
  }
}

async function list(listing, sort) {
  const { path, products } = LISTINGS[listing]
  const url = sort === undefined ? path : `${path}&${sort}`
  const { body } = await request(app.getHttpServer()).get(url).expect(200)
  const cards = products(body)
  assert.ok(cards.length > 1, `${url} lists more than one product`)
  return cards
}

const price = ({ price }) =>
  price && (price.discountedPriceInCents ?? price.regularPriceInCents)

/** Each value against the one before it: -1, 0 or 1 for every pair of neighbours. */
const steps = (values, compare) =>
  values.slice(1).map((value, i) => Math.sign(compare(values[i], value)))

const IN_ORDER = {
  [SORT_OPTIONS.PRICE_ASC]: (cards) =>
    steps(cards.map(price), (a, b) => a - b).every((step) => step <= 0),
  [SORT_OPTIONS.PRICE_DESC]: (cards) =>
    steps(cards.map(price), (a, b) => b - a).every((step) => step <= 0),
  [SORT_OPTIONS.NAME_ASC]: (cards) =>
    steps(
      cards.map(({ name }) => name),
      (a, b) => a.localeCompare(b)
    ).every((step) => step <= 0),
  [SORT_OPTIONS.NAME_DESC]: (cards) =>
    steps(
      cards.map(({ name }) => name),
      (a, b) => b.localeCompare(a)
    ).every((step) => step <= 0),
}

for (const listing of Object.keys(LISTINGS)) {
  for (const [sort, inOrder] of Object.entries(IN_ORDER)) {
    test(`${listing}: sort=${sort} lists in that order`, CASES, async () => {
      const cards = await list(listing, `sort=${sort}`)
      assert.ok(
        cards.every((card) => price(card) !== undefined),
        'every listed card has a price to compare'
      )
      assert.ok(inOrder(cards), JSON.stringify(cards.map(({ name }) => name)))
      assert.equal(inOrder(await list(listing)), false, 'differs from default')
    })
  }

  const fallbacks = ['sort=top-sellers', 'sort=bogus', 'sort=a&sort=b']
  if (listing === 'collection') {
    fallbacks.push(`sort=${SORT_OPTIONS.BEST_MATCH}`)
  }
  for (const query of fallbacks) {
    test(
      `${listing}: ${query} sorts by the listing's default`,
      CASES,
      async () => {
        assert.equal(
          await sortHandedOver(listing, query),
          defaultSort(LISTINGS[listing].kind)
        )
      }
    )
  }
}

test(
  'search: no sort sorts by best match, a category by newest, a chosen newest stays newest',
  CASES,
  async () => {
    assert.equal(await sortHandedOver('search'), SORT_OPTIONS.BEST_MATCH)
    assert.equal(await sortHandedOver('collection'), SORT_OPTIONS.NEWEST)
    assert.equal(
      await sortHandedOver('search', `sort=${SORT_OPTIONS.NEWEST}`),
      SORT_OPTIONS.NEWEST
    )
  }
)

const BEST_SELLERS = '/bff/productCollection/slug/e2e-best-sellers/page'
const bestSellers = async (query = '') => {
  const { body } = await request(app.getHttpServer())
    .get(`${BEST_SELLERS}${query}`)
    .expect(200)
  return body
}
const slugs = (body) => body.productList.map(({ slug }) => slug)

test(
  'collection: sort=best-selling lists the most units sold first, a tie in its unsorted order',
  CASES,
  async () => {
    const sorted = slugs(
      await bestSellers(`?sort=${OPTIONAL_SORT_OPTIONS.BEST_SELLING}`)
    )
    assert.deepEqual(sorted, [
      'e2e-units-most',
      'e2e-units-tie-newer',
      'e2e-units-tie-older',
      'e2e-units-fewest',
    ])
    assert.notDeepEqual(slugs(await bestSellers()), sorted)
  }
)

test(
  'collection: offers best-selling, the mock sorting by it, after newest',
  CASES,
  async () => {
    assert.deepEqual(
      (await bestSellers()).sorts,
      SORT_OPTIONS_BY_LISTING.category
    )
    assert.equal(
      await sortHandedOver(
        'collection',
        `sort=${OPTIONAL_SORT_OPTIONS.BEST_SELLING}`
      ),
      OPTIONAL_SORT_OPTIONS.BEST_SELLING
    )
  }
)

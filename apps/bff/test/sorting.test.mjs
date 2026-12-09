// Sorting through the BFF on the mock's commerce: each offered sort comes back in the order its label says, and an
// unknown or repeated `sort` falls back to the default instead of failing the request.
import { after, before, test } from 'node:test'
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
const { SORT_OPTIONS, DEFAULT_SORT_OPTION } = require('@config/constants')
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
    path: '/bff/productCollection/slug/women/page?limit=100',
    products: (body) => body.productList,
  },
  search: {
    path: '/bff/productSearch?query=shirt&limit=100',
    products: (body) => body.products,
  },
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

  for (const query of ['sort=top-sellers', 'sort=bogus', 'sort=a&sort=b']) {
    test(`${listing}: ${query} lists like the default`, CASES, async () => {
      const ids = (cards) => cards.map(({ id }) => id)
      assert.deepEqual(
        ids(await list(listing, query)),
        ids(await list(listing, `sort=${DEFAULT_SORT_OPTION}`))
      )
    })
  }
}

// The store assortment through the built BFF's routes on the mock: the de-DE store's exclusion selection hides a
// product and a variant (integrations/mock/commerce/src/generators/shopin-store-assortment.ts), en-US sells both.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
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

const CATEGORY = 'e2e-store-assortment'
const OUTSIDE = 'Electronic Steel Bike'
const WITH_EXCLUDED_VARIANT = 'Ergonomic Marble Pizza'
// Its first word: names the mock makes up for a query add one word after it, only the product's name gives all three
const SUGGEST_QUERY = 'electronic'

const wiring = createRequire(import.meta.url)('@config/shop')
const CASES = onlyTheMock(wiring, ['commerce', 'auth'])
const { AppModule } = CASES.skip ? {} : await import('../dist/app.module.js')

let app
before(async () => {
  if (CASES.skip) {
    return
  }
  app = await NestFactory.create(AppModule, { logger: false })
  app.use(cookieParser())
  app.setGlobalPrefix('bff')
  await app.init()
})
after(() => app?.close())

/** A shopper in the store of `language`, keeping its cookies */
function shopper(language) {
  const jar = new Map()
  const keep = (response) => {
    for (const cookie of response.headers['set-cookie'] ?? []) {
      const [name, value] = cookie.split(';')[0].split('=')
      jar.set(name, value)
    }
    return response
  }
  const send = (method, path, csrf, body) =>
    request(app.getHttpServer())
      [method](path)
      .set('Accept-Language', language)
      .set('Cookie', [...jar].map(([n, v]) => `${n}=${v}`).join('; '))
      .set('X-CSRF-Token', csrf ?? '')
      .send(body)
      .then(keep)
  const get = (path) => send('get', path)
  return {
    get,
    listing: async () =>
      (await get(`/bff/productCollection/slug/${CATEGORY}/page`)).body
        .productList,
    search: async (query) =>
      (await get(`/bff/productSearch?query=${encodeURIComponent(query)}`)).body,
    product: (slug) => get(`/bff/product/slug/${slug}/page`),
    addToCart: async (item) => {
      const csrf = (await get('/bff/csrf/token')).body.token
      return send('post', '/bff/cart/items', csrf, { quantity: 1, ...item })
    },
  }
}

const names = (products) => products.map((p) => p.name)
/** The fixture product named `name`, as the en-US store (which sells everything) lists it */
const fixture = async (name) =>
  (await shopper('en-US').listing()).find((p) => p.name === name)

test(
  'the en-US store lists, finds, suggests, opens and adds the product',
  CASES,
  async () => {
    const en = shopper('en-US')
    const product = await fixture(OUTSIDE)
    assert.ok(product, `${OUTSIDE} is listed in ${CATEGORY}`)

    assert.ok(names((await en.search(OUTSIDE)).products).includes(OUTSIDE))
    assert.ok(
      (await en.search(SUGGEST_QUERY)).suggestions.includes(
        OUTSIDE.toLowerCase()
      )
    )
    assert.equal((await en.product(product.slug)).status, 200)
    assert.equal((await en.addToCart({ productId: product.id })).status, 201)
  }
)

test(
  'the de-DE store does not list, find or suggest the product it excludes',
  CASES,
  async () => {
    const de = shopper('de-DE')

    assert.ok(!names(await de.listing()).includes(OUTSIDE))
    assert.ok((await de.listing()).length > 0, 'the rest of the category stays')
    assert.ok(!names((await de.search(OUTSIDE)).products).includes(OUTSIDE))
    const { suggestions } = await de.search(SUGGEST_QUERY)
    assert.ok(suggestions.length > 0, 'other suggestions stay')
    assert.ok(!suggestions.includes(OUTSIDE.toLowerCase()))
  }
)

test(
  'the de-DE store answers 404 for the excluded product and refuses it in the cart with 400',
  CASES,
  async () => {
    const de = shopper('de-DE')
    const product = await fixture(OUTSIDE)

    assert.equal((await de.product(product.slug)).status, 404)
    assert.equal((await de.addToCart({ productId: product.id })).status, 400)
  }
)

test(
  'the de-DE store leaves out the excluded variant and refuses it in the cart; en-US has it',
  CASES,
  async () => {
    const product = await fixture(WITH_EXCLUDED_VARIANT)
    const variants = async (language) =>
      (await shopper(language).product(product.slug)).body.product.variants.map(
        (v) => v.id
      )
    const en = await variants('en-US')
    const de = await variants('de-DE')
    const excluded = en.filter((id) => !de.includes(id))

    assert.equal(
      excluded.length,
      1,
      `one variant of ${WITH_EXCLUDED_VARIANT} is excluded`
    )
    assert.ok(de.length > 0, 'the other variants stay')
    const item = { productId: product.id, variantId: excluded[0] }
    assert.equal((await shopper('de-DE').addToCart(item)).status, 400)
    assert.equal(
      (await shopper('de-DE').addToCart({ ...item, variantId: de[0] })).status,
      201
    )
    assert.equal((await shopper('en-US').addToCart(item)).status, 201)
  }
)

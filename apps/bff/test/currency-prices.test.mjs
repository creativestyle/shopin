// A category page's price range, price sort and sale filter through the built BFF on the mock follow the shopper's
// currency only: its products are priced in USD and EUR on their own (integrations/mock/commerce/src/generators/
// shopin-currency-prices.ts), each currency with another order, another product on sale and another range.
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

const CATEGORY = 'e2e-currency-prices'
const LAMP = 'e2e-currency-priced-lamp'
const CHAIR = 'e2e-currency-priced-chair'
const DESK = 'e2e-currency-priced-desk'

const wiring = createRequire(import.meta.url)('@config/shop')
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

async function listing(language, query = '') {
  const { body } = await request(app.getHttpServer())
    .get(`/bff/productCollection/slug/${CATEGORY}/page?limit=100${query}`)
    .set('Accept-Language', language)
    .expect(200)
  return body
}

const slugs = (body) => body.productList.map((card) => card.slug)

const STORES = {
  'en-US': {
    currency: 'USD',
    range: { minPriceInCents: 1500, maxPriceInCents: 9900 },
    ascending: [LAMP, CHAIR, DESK],
    onSale: [CHAIR],
  },
  'de-DE': {
    currency: 'EUR',
    range: { minPriceInCents: 1900, maxPriceInCents: 12900 },
    ascending: [DESK, CHAIR, LAMP],
    onSale: [DESK],
  },
}

for (const [language, expected] of Object.entries(STORES)) {
  test(
    `${language}: the price range runs from the lowest to the highest ${expected.currency} price`,
    CASES,
    async () => {
      const body = await listing(language)
      assert.deepEqual(
        body.productList.map((card) => card.price.currency),
        [expected.currency, expected.currency, expected.currency]
      )
      assert.deepEqual(body.priceRange, expected.range)
    }
  )

  test(
    `${language}: sorting by price orders by the ${expected.currency} prices`,
    CASES,
    async () => {
      assert.deepEqual(
        slugs(await listing(language, '&sort=price-asc')),
        expected.ascending
      )
      assert.deepEqual(
        slugs(await listing(language, '&sort=price-desc')),
        [...expected.ascending].reverse()
      )
    }
  )

  test(
    `${language}: the sale filter lists only the products discounted in ${expected.currency}`,
    CASES,
    async () => {
      assert.deepEqual(
        slugs(await listing(language, '&saleOnly=true')),
        expected.onSale
      )
    }
  )
}

// Price range, price sort and sale filter through the BFF on the mock follow the shopper's currency (shopin-currency-prices.ts)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const CATEGORY = 'e2e-currency-prices'
const LAMP = 'e2e-currency-priced-lamp'
const CHAIR = 'e2e-currency-priced-chair'
const DESK = 'e2e-currency-priced-desk'

const { cases: CASES, server } = await nestApp(['commerce'])

async function listing(language, query = '') {
  const { body } = await request(server())
    .get(`/bff/productCollection/slug/${CATEGORY}/page?limit=100${query}`)
    .set('Accept-Language', language)
    .expect(200)
  return body
}

const slugs = (body) => body.productList.map((card) => card.slug)

const STORES = {
  'en-US': {
    currency: 'USD',
    range: {
      minPriceInCents: 1500,
      maxPriceInCents: 9900,
      currency: 'USD',
      fractionDigits: 2,
    },
    ascending: [LAMP, CHAIR, DESK],
    onSale: [CHAIR],
  },
  'de-DE': {
    currency: 'EUR',
    range: {
      minPriceInCents: 1900,
      maxPriceInCents: 12900,
      currency: 'EUR',
      fractionDigits: 2,
    },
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

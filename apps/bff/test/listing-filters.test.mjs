// Filters through the BFF on the mock: equal price bounds list the products at exactly that price, a minimum above the
// maximum is read as the range between them instead of failing, and facets come labelled in the shopper's language.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

// The mock's e2e-currency-prices: in USD the lamp costs 15.00, the chair 39.00 (reduced) and the desk 99.00
const CATEGORY = 'e2e-currency-prices'
const LAMP = 'e2e-currency-priced-lamp'
const CHAIR = 'e2e-currency-priced-chair'
const DESK = 'e2e-currency-priced-desk'

const { cases: CASES, server } = await nestApp(['commerce'])

const LISTINGS = {
  category: {
    path: `/bff/productCollection/slug/${CATEGORY}/page?limit=100`,
    products: (body) => body.productList,
    // Generated products, in every colour the mock offers
    facetsPath: '/bff/productCollection/slug/women/page',
  },
  search: {
    path: '/bff/productSearch?query=shirt&limit=100',
    products: (body) => body.products,
    facetsPath: '/bff/productSearch?query=shirt',
  },
}

async function list(listing, query = '', language = 'en-US') {
  const { path, products } = LISTINGS[listing]
  const { body } = await request(server())
    .get(`${path}${query}`)
    .set('Accept-Language', language)
    .expect(200)
  return { ...body, cards: products(body) }
}

const shown = ({ price }) =>
  price.discountedPriceInCents ?? price.regularPriceInCents
const slugs = (cards) => cards.map((card) => card.slug).sort()

test(
  'a category with equal price bounds lists the products at exactly that price',
  CASES,
  async () => {
    assert.deepEqual(
      slugs((await list('category', '&priceMin=3900&priceMax=3900')).cards),
      [CHAIR]
    )
  }
)

test(
  'a search with equal price bounds lists the products at exactly that price',
  CASES,
  async () => {
    const price = shown((await list('search')).cards[0])
    const { cards } = await list(
      'search',
      `&priceMin=${price}&priceMax=${price}`
    )
    assert.ok(cards.length > 0, 'lists the product at that price')
    assert.ok(
      cards.every((card) => shown(card) === price),
      JSON.stringify(cards)
    )
  }
)

test(
  'a category with a minimum above the maximum lists the products between them',
  CASES,
  async () => {
    assert.deepEqual(
      slugs((await list('category', '&priceMin=9900&priceMax=3900')).cards),
      [CHAIR, DESK]
    )
    assert.deepEqual(
      slugs((await list('category', '&priceMin=1501&priceMax=1500')).cards),
      [LAMP]
    )
  }
)

test(
  'a search with a minimum above the maximum lists what the range between them lists',
  CASES,
  async () => {
    const swapped = await list('search', '&priceMin=5000&priceMax=1000')
    const ordered = await list('search', '&priceMin=1000&priceMax=5000')
    assert.deepEqual(slugs(swapped.cards), slugs(ordered.cards))
  }
)

for (const listing of Object.keys(LISTINGS)) {
  test(
    `${listing}: facets and their values are labelled in the shopper's language`,
    CASES,
    async () => {
      const facets = async (language) =>
        (await list(listing, '', language)).facets
      const [en, de] = [await facets('en-US'), await facets('de-DE')]
      // A colour's term starts with its English name ("Red:#FF0000"); every colour the mock offers reads otherwise in German
      const colors = (facets) =>
        facets
          .find((facet) => facet.name === 'color')
          .terms.map(({ term, label }) => [term.split(':')[0], label])

      assert.deepEqual(
        en.map((facet) => facet.label),
        ['Color', 'Size', 'Material', 'Brand']
      )
      assert.deepEqual(
        de.map((facet) => facet.label),
        ['Farbe', 'Größe', 'Material', 'Marke']
      )
      assert.ok(colors(en).every(([name, label]) => label === name))
      assert.ok(colors(de).length > 0)
      assert.ok(
        colors(de).every(([name, label]) => label !== name),
        JSON.stringify(colors(de))
      )
    }
  )
}

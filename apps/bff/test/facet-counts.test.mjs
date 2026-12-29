// Facet counts through the BFF on the mock: a value's count is the number of products the listing holds with that value
// picked in its facet and every other active filter applied. Expected counts are the listing's own totals, no numbers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const { cases: CASES, server } = await nestApp(['commerce'])

const LISTINGS = {
  category: {
    path: '/bff/productCollection/slug/women/page',
    products: (body) => body.productList,
  },
  search: {
    path: '/bff/productSearch',
    params: { query: 'shirt' },
    products: (body) => body.products,
  },
}

async function list(listing, { filters, ...rest } = {}) {
  const { path, params, products } = LISTINGS[listing]
  const { body } = await request(server())
    .get(path)
    .query({
      ...params,
      limit: 100,
      ...rest,
      ...(filters && { filters: JSON.stringify(filters) }),
    })
    .expect(200)
  return { ...body, slugs: products(body).map(({ slug }) => slug) }
}

const terms = ({ facets }, name) =>
  facets.find((facet) => facet.name === name).terms

/** The facet's two values most products have */
const topTwo = (answer, name) =>
  terms(answer, name)
    .toSorted((a, b) => b.count - a.count)
    .slice(0, 2)
    .map(({ term }) => term)

for (const listing of Object.keys(LISTINGS)) {
  const activeFilters = {
    'no filter': async () => ({}),
    'one value selected': async (all) => ({
      filters: { brand: topTwo(all, 'brand').slice(0, 1) },
    }),
    'two values of one facet selected': async (all) => ({
      filters: { brand: topTwo(all, 'brand') },
    }),
    'two facets selected': async (all) => ({
      filters: {
        brand: topTwo(all, 'brand'),
        color: topTwo(all, 'color'),
      },
    }),
    'a price range and one value selected': async (all) => {
      const { minPriceInCents: min, maxPriceInCents: max } = all.priceRange
      return {
        priceMin: Math.round(min + (max - min) / 4),
        priceMax: Math.round(max - (max - min) / 4),
        filters: { brand: topTwo(all, 'brand').slice(0, 1) },
      }
    },
    'sale only': async () => ({ saleOnly: true }),
  }

  for (const [name, choose] of Object.entries(activeFilters)) {
    test(
      `${listing}: with ${name}, each value's count is what picking it lists`,
      CASES,
      async () => {
        const all = await list(listing)
        const active = await choose(all)
        const answer = await list(listing, active)

        for (const facet of all.facets) {
          const shown = terms(answer, facet.name)
          // No value leaves the list, also with no match
          assert.deepEqual(
            shown.map(({ term }) => term),
            facet.terms.map(({ term }) => term)
          )
          const listed = await Promise.all(
            shown.map(async ({ term }) => {
              const filters = { ...active.filters, [facet.name]: [term] }
              return (await list(listing, { ...active, filters })).total
            })
          )
          const counts = shown.map(({ count }) => count)
          assert.deepEqual(counts, listed, facet.name)
          assert.ok(Math.max(...counts) > 0, facet.name)
        }
        assert.deepEqual(answer.priceRange, all.priceRange)
      }
    )
  }

  test(
    `${listing}: two values of a facet list the products of either, a second facet only those of both`,
    CASES,
    async () => {
      const all = await list(listing)
      const brands = topTwo(all, 'brand')
      const [color] = topTwo(all, 'color')
      const slugsOf = async (filters) =>
        new Set((await list(listing, { filters })).slugs)
      const [first, second, either, colored, both] = await Promise.all([
        slugsOf({ brand: [brands[0]] }),
        slugsOf({ brand: [brands[1]] }),
        slugsOf({ brand: brands }),
        slugsOf({ color: [color] }),
        slugsOf({ brand: brands, color: [color] }),
      ])

      assert.ok(first.size > 0 && second.size > 0 && both.size > 0)
      assert.deepEqual([...either].sort(), [...first.union(second)].sort())
      assert.deepEqual(
        [...both].sort(),
        [...either.intersection(colored)].sort()
      )
    }
  )

  // `toString` is on every object, so a lookup by key alone would find it
  for (const unknown of ['no-such-facet', 'toString']) {
    test(
      `${listing}: an unknown facet key (${unknown}) is ignored`,
      CASES,
      async () => {
        const all = await list(listing)
        const filters = { [unknown]: ['x'] }
        assert.deepEqual(await list(listing, { filters }), all)
      }
    )
  }
}

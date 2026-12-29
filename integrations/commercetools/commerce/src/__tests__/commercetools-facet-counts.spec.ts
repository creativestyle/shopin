import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { fakeStores } from './fake-stores'

const ATTRIBUTES = [
  { name: 'brand', label: { 'en-US': 'Brand' }, fieldType: 'text' },
  { name: 'color', label: { 'en-US': 'Color' }, fieldType: 'enum' },
  { name: 'size', label: { 'en-US': 'Size' }, fieldType: 'enum' },
]

const brand = (value: string) => ({
  exact: { field: 'variants.attributes.brand', value, fieldType: 'text' },
})
const color = (value: string) => ({
  exact: { field: 'variants.attributes.color.key', value },
})

interface Body {
  query: unknown
  postFilter?: unknown
  facets: Record<string, { name: string; level?: string; limit?: number }>[]
  limit: number
}
interface Listing {
  filters?: Record<string, string[]>
  saleOnly?: boolean
  priceMin?: number
  priceMax?: number
}

const namesOf = ({ facets }: Body) =>
  facets.map((facet) => Object.values(facet)[0]?.name ?? '')

/** The main search counts each value 9; a count search counts red, a value of every facet it is asked for, 4 */
function searchClient() {
  const post = mock.fn((request: { body: Body }) => ({
    execute: async () => {
      const main = request.body.limit > 0
      const buckets = main
        ? ['red', 'blue'].map((key) => ({ key, count: 9 }))
        : [{ key: 'red', count: 4 }]
      const price = main ? { min: 990, max: 18990 } : { min: 2000, max: 3000 }
      const facets = namesOf(request.body).map((name) =>
        name === 'price-facet'
          ? { name, count: 2, ...price }
          : { name, buckets }
      )
      return { body: { results: [], total: 0, facets } }
    },
  }))
  const categories = [{ id: 'c-1', slug: { 'en-US': 'shirts' } }]
  const client = {
    products: () => ({ search: () => ({ post }) }),
    categories: () => ({
      get: () => ({ execute: async () => ({ body: { results: categories } }) }),
    }),
  }
  return {
    client,
    bodies: () => post.mock.calls.map((c) => c.arguments[0].body),
  }
}

const deps = (client: object, attributes: object[]) =>
  [
    client,
    { getCurrentLanguage: () => 'en-US' },
    { getFilterableAttributes: async () => attributes },
    fakeStores(),
  ] as never as [never, never, never, never]

const REQUESTS = {
  'category listing': (
    client: object,
    listing: Listing,
    attributes: object[]
  ) =>
    new ProductCollectionService(
      ...deps(client, attributes)
    ).getProductCollection(
      'shirts',
      1,
      24,
      undefined,
      listing.filters,
      listing.saleOnly,
      listing.priceMin,
      listing.priceMax
    ),
  'search results': (client: object, listing: Listing, attributes: object[]) =>
    new ProductSearchService(...deps(client, attributes)).searchProducts({
      query: 'shirt',
      faceted: true,
      ...listing,
    }),
}

for (const [name, request] of Object.entries(REQUESTS)) {
  describe(`commercetools facet counts (${name})`, () => {
    /** The main search, the search that counts each facet, and the answer */
    const run = async (listing: Listing, attributes = ATTRIBUTES) => {
      const { client, bodies } = searchClient()
      const answer = await request(client, listing, attributes)
      const [main, ...counts] = bodies()
      assert.ok(main)
      const counting = (attribute: string) => {
        const found = counts.filter((body) =>
          namesOf(body).includes(`${attribute}-facet`)
        )
        assert.ok(found.length <= 1, `${attribute} is counted twice`)
        return JSON.stringify(found[0]?.query)
      }
      return { main, counts, counting, answer }
    }
    const has = (query: string | undefined, filter: object) =>
      query?.includes(JSON.stringify(filter))

    it('joins the values of a facet with or and the facets with and', async () => {
      const { main } = await run({
        filters: { brand: ['A', 'B'], color: ['red'] },
      })
      assert.deepEqual(main.postFilter, {
        and: [{ or: [brand('A'), brand('B')] }, color('red')],
      })
    })

    it("leaves a facet's own selection out of its counts, and no other", async () => {
      const { counting } = await run({
        filters: { brand: ['A', 'B'], color: ['red'] },
      })
      const brands = { or: [brand('A'), brand('B')] }

      assert.ok(!has(counting('brand'), brand('A')))
      assert.ok(has(counting('brand'), color('red')))
      assert.ok(!has(counting('color'), color('red')))
      assert.ok(has(counting('color'), brands))
      assert.ok(has(counting('size'), brands))
      assert.ok(has(counting('size'), color('red')))
    })

    it('counts every facet under the price range and sale only', async () => {
      const { counts } = await run({
        filters: { brand: ['A'] },
        saleOnly: true,
        priceMin: 1000,
        priceMax: 5000,
      })
      const field = 'variants.prices.currentCentAmount'
      const sale = { field: 'variants.prices.discounted', value: true }
      assert.equal(counts.length, 2)
      for (const { query } of counts) {
        assert.ok(has(JSON.stringify(query), { field, gte: 1000, lte: 5000 }))
        assert.ok(has(JSON.stringify(query), sale))
      }
    })

    it('drops an unknown facet key', async () => {
      const { main, counts } = await run({ filters: { toString: ['x'] } })
      assert.equal(main.postFilter, undefined)
      assert.equal(counts.length, 0)
    })

    it('counts products, not variants, for at most 200 values in every search', async () => {
      const { main, counts } = await run({ filters: { brand: ['A'] } })
      for (const { facets } of [main, ...counts]) {
        for (const { distinct } of facets.filter((f) => f.distinct)) {
          assert.notEqual(distinct?.level, 'variants')
          assert.equal(distinct?.limit, 200)
        }
      }
    })

    for (const [active, listing, searches] of [
      ['no filter', {}, 1],
      ['one facet', { filters: { brand: ['A'] } }, 2],
      ['two facets', { filters: { brand: ['A'], color: ['red'] } }, 4],
      ['one facet and a price', { filters: { brand: ['A'] }, priceMin: 1 }, 3],
    ] as [string, Listing, number][]) {
      it(`sends ${searches} searches with ${active}, the counts without products`, async () => {
        const { counts } = await run(listing)
        assert.equal(1 + counts.length, searches)
        assert.ok(counts.every(({ limit }) => limit === 0))
      })
    }

    it('gives 10 selected facets a count search of their own, and counts the further ones under every filter', async () => {
      const names = Array.from({ length: 13 }, (_, i) => `attr-${i}`)
      const { main, counts } = await run(
        { filters: Object.fromEntries(names.map((n) => [n, [`of ${n}`]])) },
        names.map((n) => ({
          name: n,
          label: { 'en-US': n },
          fieldType: 'text',
        }))
      )
      const values = (filter: unknown) =>
        names.filter((n) => JSON.stringify(filter).includes(`"of ${n}"`))
      const [shared, ...own] = counts

      assert.equal(1 + counts.length, 12)
      assert.deepEqual(values(main.postFilter), names)
      assert.deepEqual(
        namesOf(shared!),
        names.slice(10).map((n) => `${n}-facet`)
      )
      assert.deepEqual(values(shared!.query), names)
      for (const [i, body] of own.entries()) {
        assert.deepEqual(namesOf(body), [`${names[i]}-facet`])
        assert.deepEqual(
          values(body.query),
          names.filter((n) => n !== names[i])
        )
      }
    })

    it('sends no search without a facet to count', async () => {
      const { counts } = await run({
        filters: { brand: ['A'], color: ['red'], size: ['m'] },
      })
      assert.equal(counts.length, 3)
      assert.ok(counts.every((body) => namesOf(body).length === 1))
    })

    it('shows the counts of the count searches, 0 for a value without a match, and the price range of the main search', async () => {
      const { answer } = await run({ filters: { brand: ['red'] } })
      const shown = (answer.facets ?? []).map(
        ({ name, terms }) =>
          `${name} ${terms.map(({ term, count }) => `${term} ${count}`)}`
      )
      // No other filter narrows brand, so the main search counts it
      assert.deepEqual(shown, [
        'brand red 9,blue 9',
        'color red 4,blue 0',
        'size red 4,blue 0',
      ])
      assert.equal(answer.priceRange?.minPriceInCents, 990)
    })
  })
}

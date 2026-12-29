import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import type { Facet } from '@core/contracts/product-collection/facet'
import { ProductCollectionService, ProductSearchService } from '../services'

type Language = 'en-US' | 'de-DE'

// The mock's own faker per language, as MockApi picks it
let fakers: Record<Language, Faker>
before(async () => {
  const { faker, fakerDE } = await import('@faker-js/faker')
  fakers = { 'en-US': faker, 'de-DE': fakerDE }
})

const services = (language: Language) =>
  [
    { getFaker: () => fakers[language] },
    { getCurrentLanguage: () => language },
  ] as [never, never]

const listingFacets = async (language: Language) =>
  (
    await new ProductCollectionService(
      ...services(language)
    ).getProductCollection('women', 1, 100)
  ).facets ?? []

const searchFacets = async (language: Language) =>
  (
    await new ProductSearchService(...services(language)).searchProducts({
      query: 'shirt',
    })
  ).facets ?? []

const facet = (facets: Facet[], name: string) =>
  facets.find((f) => f.name === name)!
const label = (facets: Facet[], name: string, term: string) =>
  facet(facets, name).terms.find((t) => t.term === term)?.label

for (const [where, read] of [
  ['listing', listingFacets],
  ['search', searchFacets],
] as const) {
  describe(`mock facet labels (${where})`, () => {
    it('names the facets in the language', async () => {
      assert.deepEqual(
        (await read('en-US')).map((f) => f.label),
        ['Color', 'Size', 'Material', 'Brand']
      )
      assert.deepEqual(
        (await read('de-DE')).map((f) => f.label),
        ['Farbe', 'Größe', 'Material', 'Marke']
      )
    })

    it("labels values in the language and keeps each value's term", async () => {
      const [en, de] = [await read('en-US'), await read('de-DE')]
      assert.equal(label(en, 'color', 'Red:#FF0000'), 'Red')
      assert.equal(label(de, 'color', 'Red:#FF0000'), 'Rot')
      assert.equal(label(en, 'material', 'Leather'), 'Leather')
      assert.equal(label(de, 'material', 'Leather'), 'Leder')
      // Brand names and sizes read the same in every language
      assert.equal(label(de, 'brand', 'Nike'), 'Nike')
      assert.equal(label(de, 'size', 'M'), 'M')
      for (const name of ['color', 'size', 'material', 'brand']) {
        assert.deepEqual(
          facet(de, name)
            .terms.map((t) => t.term)
            .sort(),
          facet(en, name)
            .terms.map((t) => t.term)
            .sort()
        )
      }
    })

    it('orders text values by their label in the language', async () => {
      const labels = facet(await read('de-DE'), 'material').terms.map(
        (t) => t.label
      )
      assert.deepEqual(
        labels,
        [...labels].sort((a, b) => a.localeCompare(b))
      )
    })
  })
}

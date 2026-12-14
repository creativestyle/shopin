import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { LOCALIZED_CATEGORY } from '../generators'
import { ProductCollectionService } from '../services'

const { slugByLocale } = LOCALIZED_CATEGORY

let faker: Faker
before(async () => {
  ;({ faker } = await import('@faker-js/faker'))
})

const listing = (slug: string) =>
  new ProductCollectionService(
    { getFaker: () => faker } as never,
    { getCurrentLanguage: () => 'en-US' } as never
  ).getProductCollection(slug)

describe('mock localized category', () => {
  it('has a de-DE slug of its own', () => {
    assert.notEqual(slugByLocale['de-DE'], slugByLocale['en-US'])
  })

  it('returns its slug per locale under either slug', async () => {
    for (const slug of Object.values(slugByLocale)) {
      assert.deepEqual((await listing(slug)).slugByLocale, slugByLocale)
    }
  })

  it('serves the same category under both slugs', async () => {
    const [en, de] = await Promise.all([
      listing(slugByLocale['en-US']),
      listing(slugByLocale['de-DE']),
    ])
    assert.deepEqual(de, en)
  })

  it('returns no slug per locale for a generated category', async () => {
    assert.equal((await listing('beauty-0')).slugByLocale, undefined)
  })
})

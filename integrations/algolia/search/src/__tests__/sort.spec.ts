import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import {
  buildAlgoliaSortReplicas,
  resolveAlgoliaSortIndex,
} from '../mappers/algolia-query-utils'

const LANGUAGES = ['en-US', 'de-DE']

describe('Algolia sort indices', () => {
  const replicas = buildAlgoliaSortReplicas('products', LANGUAGES)
  const replicaNames = replicas.map((replica) => replica.indexName)

  // The sorts search offers but best match, which ranks on the primary index
  const replicaSorts = SORT_OPTIONS_BY_LISTING.search.filter(
    (sort) => sort !== SORT_OPTIONS.BEST_MATCH
  )

  for (const language of LANGUAGES) {
    for (const sort of replicaSorts) {
      it(`sorts ${sort} in ${language} on a replica the sync script creates`, () => {
        const indexName = resolveAlgoliaSortIndex('products', sort, language)
        assert.ok(replicaNames.includes(indexName), indexName)
      })
    }
  }

  it('searches best match on the primary index, which is no replica', () => {
    assert.equal(
      resolveAlgoliaSortIndex('products', SORT_OPTIONS.BEST_MATCH, 'en-US'),
      'products'
    )
    assert.ok(!replicaNames.includes('products'))
  })

  it('gives every offered sort option its own index', () => {
    const sorts = SORT_OPTIONS_BY_LISTING.search
    const indices = sorts.map((sort) =>
      resolveAlgoliaSortIndex('products', sort, 'en-US')
    )
    assert.equal(new Set(indices).size, sorts.length)
  })

  it('ranks each replica by the field its sort names', () => {
    for (const expected of [
      { indexName: 'products_newest', ranking: ['desc(createdAt)'] },
      {
        indexName: 'products_price_de_DE_asc',
        ranking: ['asc(price_de_DE_centAmount)'],
      },
      {
        indexName: 'products_name_en_US_desc',
        ranking: ['desc(name_en_US)'],
      },
    ]) {
      assert.deepEqual(
        replicas.find((replica) => replica.indexName === expected.indexName),
        expected
      )
    }
    assert.equal(replicas.length, 2 * 4 + 1)
  })
})

import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import {
  buildAlgoliaSortReplicas,
  resolveAlgoliaSortIndex,
} from '../mappers/algolia-query-utils'

const LANGUAGES = ['en-US', 'de-DE']

describe('Algolia sort indices', () => {
  const replicas = buildAlgoliaSortReplicas('products', LANGUAGES)

  it.each(
    LANGUAGES.flatMap((language) =>
      SORT_OPTIONS_BY_LISTING.category.map((sort) => [sort, language] as const)
    )
  )('sorts %s in %s on a replica the sync script creates', (sort, language) => {
    const indexName = resolveAlgoliaSortIndex('products', sort, language)
    expect(replicas.map((replica) => replica.indexName)).toContain(indexName)
  })

  it('searches best match on the primary index, which is no replica', () => {
    expect(
      resolveAlgoliaSortIndex('products', SORT_OPTIONS.BEST_MATCH, 'en-US')
    ).toBe('products')
    expect(replicas.map((replica) => replica.indexName)).not.toContain(
      'products'
    )
  })

  it('gives every offered sort option its own index', () => {
    const sorts = SORT_OPTIONS_BY_LISTING.search
    const indices = sorts.map((sort) =>
      resolveAlgoliaSortIndex('products', sort, 'en-US')
    )
    expect(new Set(indices).size).toBe(sorts.length)
  })

  it('ranks each replica by the field its sort names', () => {
    expect(replicas).toEqual(
      expect.arrayContaining([
        { indexName: 'products_newest', ranking: ['desc(createdAt)'] },
        {
          indexName: 'products_price_de_DE_asc',
          ranking: ['asc(price_de_DE_centAmount)'],
        },
        {
          indexName: 'products_name_en_US_desc',
          ranking: ['desc(name_en_US)'],
        },
      ])
    )
    expect(replicas).toHaveLength(2 * 4 + 1)
  })
})

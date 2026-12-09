import { VALID_SORT_OPTIONS } from '@config/constants'
import {
  buildAlgoliaSortReplicas,
  resolveAlgoliaSortIndex,
} from '../mappers/algolia-query-utils'

const LANGUAGES = ['en-US', 'de-DE']

describe('Algolia sort indices', () => {
  const replicas = buildAlgoliaSortReplicas('products', LANGUAGES)

  it.each(
    LANGUAGES.flatMap((language) =>
      VALID_SORT_OPTIONS.map((sort) => [sort, language] as const)
    )
  )(
    'sorts %s in %s on a replica the sync script creates',
    (sort, language) => {
      const indexName = resolveAlgoliaSortIndex('products', sort, language)
      expect(replicas.map((replica) => replica.indexName)).toContain(
        indexName
      )
    }
  )

  it('gives every offered sort option its own index', () => {
    const indices = VALID_SORT_OPTIONS.map((sort) =>
      resolveAlgoliaSortIndex('products', sort, 'en-US')
    )
    expect(new Set(indices).size).toBe(VALID_SORT_OPTIONS.length)
    expect(indices).not.toContain('products')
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

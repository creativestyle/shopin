import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OPTIONAL_SORT_OPTIONS, SORT_OPTIONS } from '@config/constants'
import {
  offeredSort,
  offeredSorts,
  sortSchema,
} from './product-collection-page'

const { BEST_SELLING } = OPTIONAL_SORT_OPTIONS

describe('offered sorts', () => {
  it('lists best-selling after newest when the integration sorts by it', () => {
    assert.deepEqual(offeredSorts('category', [BEST_SELLING]), [
      SORT_OPTIONS.NEWEST,
      BEST_SELLING,
      SORT_OPTIONS.PRICE_ASC,
      SORT_OPTIONS.PRICE_DESC,
      SORT_OPTIONS.NAME_ASC,
      SORT_OPTIONS.NAME_DESC,
    ])
  })

  it('leaves best-selling out when the integration names no optional sort', () => {
    assert.deepEqual(offeredSorts('category'), [
      SORT_OPTIONS.NEWEST,
      SORT_OPTIONS.PRICE_ASC,
      SORT_OPTIONS.PRICE_DESC,
      SORT_OPTIONS.NAME_ASC,
      SORT_OPTIONS.NAME_DESC,
    ])
  })

  it('never offers best-selling on search', () => {
    const sorts: readonly string[] = offeredSorts('search', [BEST_SELLING])
    assert.ok(!sorts.includes(BEST_SELLING))
  })

  it('keeps a sort from the URL only where it is offered, else the default', () => {
    const sort = sortSchema('category').parse(BEST_SELLING)
    assert.equal(
      offeredSort('category', offeredSorts('category', [BEST_SELLING]), sort),
      BEST_SELLING
    )
    assert.equal(
      offeredSort('category', offeredSorts('category'), sort),
      SORT_OPTIONS.NEWEST
    )
  })
})

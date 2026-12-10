import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SORT_OPTIONS, SORT_OPTIONS_BY_LISTING } from '@config/constants'
import type { ProductCardWithAttributes } from '../generators'
import { sortProductCards } from '../helpers/product-card-filters'

const card = (
  name: string,
  regularPriceInCents?: number,
  discountedPriceInCents?: number
) =>
  ({
    name,
    price:
      regularPriceInCents === undefined
        ? undefined
        : { regularPriceInCents, discountedPriceInCents, currency: 'EUR' },
  }) as ProductCardWithAttributes

const CARDS = [
  card('Bravo', 3000),
  card('Alpha', 5000, 1000),
  card('Delta'),
  card('Charlie', 2000),
]
const names = (cards: ProductCardWithAttributes[]) =>
  cards.map(({ name }) => name)

describe('mock sortProductCards', () => {
  it('orders by the price shown, discounted where there is one, cheapest first', () => {
    assert.deepEqual(names(sortProductCards(CARDS, SORT_OPTIONS.PRICE_ASC)), [
      'Alpha',
      'Charlie',
      'Bravo',
      'Delta',
    ])
  })

  it('orders by price, dearest first, with cards without a price still last', () => {
    assert.deepEqual(names(sortProductCards(CARDS, SORT_OPTIONS.PRICE_DESC)), [
      'Bravo',
      'Charlie',
      'Alpha',
      'Delta',
    ])
  })

  it('orders by name', () => {
    assert.deepEqual(names(sortProductCards(CARDS, SORT_OPTIONS.NAME_ASC)), [
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
    ])
  })

  it('orders by name, Z to A', () => {
    assert.deepEqual(names(sortProductCards(CARDS, SORT_OPTIONS.NAME_DESC)), [
      'Delta',
      'Charlie',
      'Bravo',
      'Alpha',
    ])
  })

  it('lists newest first by keeping the generated order, which is newest first', () => {
    assert.equal(sortProductCards(CARDS, SORT_OPTIONS.NEWEST), CARDS)
  })

  it('lists best match in the order the search returned', () => {
    assert.equal(sortProductCards(CARDS, SORT_OPTIONS.BEST_MATCH), CARDS)
  })

  it('gives every sort a category offers its own order', () => {
    const sorts = SORT_OPTIONS_BY_LISTING.category
    const orders = sorts.map((sort) =>
      names(sortProductCards(CARDS, sort)).join()
    )
    assert.equal(new Set(orders).size, sorts.length)
  })
})

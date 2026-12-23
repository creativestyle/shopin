import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
} from '@config/constants'
import { BEST_SELLERS, type ProductCardWithAttributes } from '../generators'
import { sortProductCards } from '../helpers/product-card-filters'

const card = (
  name: string,
  slug: string,
  regularPriceInCents?: number,
  discountedPriceInCents?: number
) =>
  ({
    name,
    slug,
    price:
      regularPriceInCents === undefined
        ? undefined
        : { regularPriceInCents, discountedPriceInCents, currency: 'EUR' },
  }) as ProductCardWithAttributes

// Units sold: Delta 40, Alpha and Charlie 25 each, Bravo 5
const CARDS = [
  card('Bravo', BEST_SELLERS.fewest, 3000),
  card('Alpha', BEST_SELLERS.tieNewer, 5000, 1000),
  card('Delta', BEST_SELLERS.most),
  card('Charlie', BEST_SELLERS.tieOlder, 2000),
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

  it('orders by units sold, most first, equal ones in the generated order', () => {
    assert.deepEqual(
      names(sortProductCards(CARDS, OPTIONAL_SORT_OPTIONS.BEST_SELLING)),
      ['Delta', 'Alpha', 'Charlie', 'Bravo']
    )
    assert.deepEqual(
      names(
        sortProductCards(
          [...CARDS].reverse(),
          OPTIONAL_SORT_OPTIONS.BEST_SELLING
        )
      ),
      ['Delta', 'Charlie', 'Alpha', 'Bravo']
    )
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

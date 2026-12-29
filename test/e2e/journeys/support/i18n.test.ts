/** How t() formats a plural message and readCount() reads its count back, in both storefront languages. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCount, t, tCountPattern, tPattern } from './i18n'

const KEY = 'productCollection.filters.resultCount'

test('t() formats a plural message as the storefront renders it', () => {
  assert.equal(t(KEY, { count: 0 }, 'en-US'), 'No products found')
  assert.equal(t(KEY, { count: 1 }, 'en-US'), '1 product found')
  assert.equal(t(KEY, { count: 1234 }, 'en-US'), '1,234 products found')
  assert.equal(t(KEY, { count: 1234 }, 'de-DE'), '1.234 Produkte gefunden')
})

test('readCount() reads back any count a plural message says, and nothing from other text', () => {
  for (const locale of ['en-US', 'de-DE'] as const) {
    for (const count of [0, 1, 2, 24, 1234]) {
      assert.equal(readCount(KEY, t(KEY, { count }, locale), locale), count)
    }
    assert.equal(readCount(KEY, 'Loading...', locale), undefined)
    assert.match(t(KEY, { count: 0 }, locale), tCountPattern(KEY, locale))
    assert.match(t(KEY, { count: 24 }, locale), tCountPattern(KEY, locale))
    assert.doesNotMatch('Loading...', tCountPattern(KEY, locale))
  }
})

test('a pattern is refused for a plural message, which only t() formats, and t() refuses any other ICU message', () => {
  assert.throws(() => tPattern(KEY), /supported by t\(\) only/)
  assert.throws(
    () =>
      t('checkout.shipping.split.errors.unassigned', { name: 'A', count: 2 }),
    /only a plain plural message/
  )
})

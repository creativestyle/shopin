/**
 * A plural message's pattern matches each of its forms in its language, with
 * the number as the first group, and only the number asked for.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pluralCountSource } from './i18n'

const KEY = 'searchResults.resultCount'

const whole = (source: string) => new RegExp(`^${source}$`)

test('matches every plural form and reads the number from it', () => {
  const english = whole(pluralCountSource(KEY, undefined, 'en-US'))
  assert.equal(english.exec('1 product')?.[1], '1')
  assert.equal(english.exec('24 products')?.[1], '24')
  assert.equal(english.exec('24 Produkte'), null)

  const german = whole(pluralCountSource(KEY, undefined, 'de-DE'))
  assert.equal(german.exec('1 Produkt')?.[1], '1')
  assert.equal(german.exec('11 Produkte')?.[1], '11')
})

test('matches only the number it is given', () => {
  const three = whole(pluralCountSource(KEY, 3, 'en-US'))
  assert.match('3 products', three)
  assert.doesNotMatch('24 products', three)
})

test('refuses a message without plural forms', () => {
  assert.throws(() => pluralCountSource('searchResults.breadcrumb'))
})

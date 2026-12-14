import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith } from '@core/contracts/testing/mock-calls'
import {
  fakeTailoredSlugs,
  tailoring,
  tailoringApi,
  type Page,
} from './fake-tailoring'

/** A tailoring that sets only slugs */
const slugged = (
  id: string,
  productId: string,
  slug: Record<string, string>,
  published = true
) => tailoring(id, productId, { slug }, published)

/** The slug index over a tailoring query answering `pages` in order */
function slugIndex(...pages: Page[]) {
  const api = tailoringApi({ index: pages })
  return { slugs: fakeTailoredSlugs(api.api), ...api }
}

const silenceWarnings = () => mock.method(Logger.prototype, 'warn', () => {})
/** Lets a read started in the background answer */
const settle = () => new Promise(setImmediate)
const SECOND = 1000
const MINUTE = 60 * SECOND

describe('the tailored slug index', () => {
  beforeEach(() => mock.timers.enable({ apis: ['Date'] }))
  afterEach(() => {
    mock.restoreAll()
    mock.timers.reset()
  })

  it("finds the product by a slug of the store's published tailoring, per language", async () => {
    const { slugs, inStoreKeyWithStoreKeyValue } = slugIndex([
      slugged('t-1', 'product-1', {
        'de-DE': 'hemd-berlin',
        'en-US': 'berlin-shirt',
      }),
    ])

    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.equal(
      await slugs.productId('eu-store', 'en-US', 'berlin-shirt'),
      'product-1'
    )
    assert.equal(
      await slugs.productId('eu-store', 'en-US', 'hemd-berlin'),
      undefined
    )
    assert.ok(calledWith(inStoreKeyWithStoreKeyValue, { storeKey: 'eu-store' }))
  })

  it('leaves out an unpublished tailoring', async () => {
    const { slugs } = slugIndex([
      slugged('t-1', 'product-1', { 'de-DE': 'entwurf' }, false),
    ])

    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'entwurf'),
      undefined
    )
  })

  it('reads only the slugs, so another malformed field of one tailoring does not break the others', async () => {
    const { slugs } = slugIndex([
      tailoring('t-1', 'product-1', { name: 42, variants: 'none' }),
      slugged('t-2', 'product-2', { 'de-DE': 'hemd-berlin' }),
    ])

    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-2'
    )
  })

  it('reads all pages of published tailorings, by id, 500 at a time', async () => {
    const full = Array.from({ length: 500 }, (_, i) =>
      slugged(`t-${String(i).padStart(3, '0')}`, `product-${i}`, {
        'de-DE': `slug-${i}`,
      })
    )
    const { slugs, get } = slugIndex(full, [
      slugged('t-500', 'product-500', { 'de-DE': 'slug-500' }),
    ])

    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'slug-500'),
      'product-500'
    )
    assert.deepEqual(
      get.mock.calls.map((call) => call.arguments[0].queryArgs),
      [
        {
          where: 'published = true',
          sort: 'id asc',
          limit: 500,
          withTotal: false,
        },
        {
          where: 'published = true and id > "t-499"',
          sort: 'id asc',
          limit: 500,
          withTotal: false,
        },
      ]
    )
  })

  it('is read once per store, and a concurrent lookup shares the read', async () => {
    const { slugs, get } = slugIndex(
      [slugged('t-1', 'product-1', { 'de-DE': 'hemd-berlin' })],
      [slugged('t-2', 'product-2', { 'en-US': 'ny-shirt' })]
    )

    await Promise.all([
      slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      slugs.productId('eu-store', 'de-DE', 'other'),
    ])
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.equal(get.mock.callCount(), 1)

    assert.equal(
      await slugs.productId('us-store', 'en-US', 'ny-shirt'),
      'product-2'
    )
    assert.equal(get.mock.callCount(), 2)
  })

  it('is read again in the background once five minutes have passed, answering from the old index meanwhile', async () => {
    const { slugs, get } = slugIndex(
      [slugged('t-1', 'product-1', { 'de-DE': 'hemd' })],
      [slugged('t-1', 'product-2', { 'de-DE': 'hemd' })]
    )

    await slugs.productId('eu-store', 'de-DE', 'hemd')
    mock.timers.tick(5 * MINUTE - 1)
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd'),
      'product-1'
    )

    mock.timers.tick(1)
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd'),
      'product-1'
    )
    await settle()
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd'),
      'product-2'
    )
    assert.equal(get.mock.callCount(), 2)
  })

  it('is read again once on a miss when older than a minute, so a just-published slug opens', async () => {
    const { slugs, get } = slugIndex(
      [slugged('t-1', 'product-1', { 'de-DE': 'alt' })],
      [
        slugged('t-1', 'product-1', { 'de-DE': 'alt' }),
        slugged('t-2', 'product-2', { 'de-DE': 'neu' }),
      ]
    )

    await slugs.productId('eu-store', 'de-DE', 'alt')
    mock.timers.tick(MINUTE - 1)
    assert.equal(await slugs.productId('eu-store', 'de-DE', 'neu'), undefined)
    assert.equal(get.mock.callCount(), 1)

    mock.timers.tick(1)
    const lookups = await Promise.all([
      slugs.productId('eu-store', 'de-DE', 'neu'),
      slugs.productId('eu-store', 'de-DE', 'unbekannt'),
    ])
    assert.deepEqual(lookups, ['product-2', undefined])
    assert.equal(get.mock.callCount(), 2)

    mock.timers.tick(10 * SECOND)
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'unbekannt'),
      undefined
    )
    assert.equal(get.mock.callCount(), 2)
  })

  it('keeps serving the last index when a read fails, which is logged; no read is tried for 30 seconds', async () => {
    const warn = silenceWarnings()
    const { slugs, get } = slugIndex(
      [slugged('t-1', 'product-1', { 'de-DE': 'hemd-berlin' })],
      new Error('down'),
      [slugged('t-2', 'product-2', { 'de-DE': 'neu' })]
    )

    await slugs.productId('eu-store', 'de-DE', 'hemd-berlin')
    mock.timers.tick(5 * MINUTE)
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    await settle()
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.ok(
      calledWith(
        warn,
        (context: { ctStoreKey?: string }) => context.ctStoreKey === 'eu-store',
        'Failed to read the tailored product slugs of commercetools Store "eu-store".'
      )
    )
    assert.equal(get.mock.callCount(), 2)

    mock.timers.tick(30 * SECOND - 1)
    assert.equal(await slugs.productId('eu-store', 'de-DE', 'neu'), undefined)
    assert.equal(get.mock.callCount(), 2)

    mock.timers.tick(1)
    assert.equal(await slugs.productId('eu-store', 'de-DE', 'neu'), 'product-2')
    assert.equal(get.mock.callCount(), 3)
  })

  it('finds nothing when the first read fails, and reads again after 30 seconds', async () => {
    silenceWarnings()
    const { slugs, get } = slugIndex(new Error('down'), [
      slugged('t-1', 'product-1', { 'de-DE': 'hemd-berlin' }),
    ])

    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      undefined
    )
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      undefined
    )
    assert.equal(get.mock.callCount(), 1)

    mock.timers.tick(30 * SECOND)
    assert.equal(
      await slugs.productId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.equal(get.mock.callCount(), 2)
  })

  it('answers from the index already built without waiting, and starts reading a missing or expired one', async () => {
    const { slugs, get } = slugIndex(
      [slugged('t-1', 'product-1', { 'de-DE': 'hemd-berlin' })],
      [slugged('t-1', 'product-2', { 'de-DE': 'hemd-berlin' })]
    )

    assert.equal(
      slugs.builtProductId('eu-store', 'de-DE', 'hemd-berlin'),
      undefined
    )
    assert.equal(get.mock.callCount(), 1)
    await settle()
    assert.equal(
      slugs.builtProductId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.equal(get.mock.callCount(), 1)

    mock.timers.tick(5 * MINUTE)
    assert.equal(
      slugs.builtProductId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-1'
    )
    assert.equal(get.mock.callCount(), 2)
    await settle()
    assert.equal(
      slugs.builtProductId('eu-store', 'de-DE', 'hemd-berlin'),
      'product-2'
    )
  })
})

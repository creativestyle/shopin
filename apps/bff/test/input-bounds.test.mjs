// Input at the edge of the built BFF over the mock: each id, slug and number is taken up to its bound and refused
// past it with 400 (404 for a content slug), and the answer repeats nothing the visitor sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_ORDERS_OFFSET,
  MAX_ORDERS_PER_REQUEST,
  MAX_PAGE,
  MAX_PRICE_IN_CENTS,
  MAX_WISHLIST_ITEMS_PER_PAGE,
} from '@config/constants'
import { nestApp } from './support/nest-app.mjs'
import { browser } from './support/browser.mjs'

const { cases: CASES, server } = await nestApp(
  ['commerce', 'psp', 'auth', 'cms'],
  { errorFilter: true }
)

const get = (path) => browser(server).send('get', `/bff${path}`)

/** A refusal: 400, the fixed message, and only the code and the top-level field of each issue. */
function assertRefused({ status, body }, field) {
  assert.equal(status, 400, JSON.stringify(body))
  assert.deepEqual(Object.keys(body).sort(), [
    'issues',
    'message',
    'statusCode',
  ])
  assert.equal(body.message, 'Validation failed')
  assert.ok(body.issues.length)
  for (const { code, ...rest } of body.issues) {
    assert.equal(typeof code, 'string')
    assert.deepEqual(rest, { path: [field] })
  }
}

const address = (id) => ({
  id,
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  country: 'DE',
  streetName: 'Hauptstraße',
  postalCode: '10115',
  city: 'Berlin',
})
const returned = {
  items: [{ lineItemId: 'line-1', quantity: 1 }],
  reason: 'damaged',
}
const ADDRESSES = '/customer/me/addresses'

for (const [method, path, field, body] of [
  ['get', (id) => `/order/${id}`, 'orderId'],
  ['post', (id) => `/order/${id}/returns`, 'orderId', () => returned],
  ['post', (id) => `/order/${id}/reorder`, 'orderId'],
  ['put', (id) => `${ADDRESSES}/${id}`, 'addressId', address],
  ['delete', (id) => `${ADDRESSES}/${id}`, 'addressId'],
  ['put', (id) => `${ADDRESSES}/${id}/shipping`, 'addressId'],
  ['put', (id) => `${ADDRESSES}/${id}/billing`, 'addressId'],
]) {
  const send = (id) =>
    browser(server).send(
      method,
      `/bff${path(encodeURIComponent(id))}`,
      body?.(id)
    )

  test(`${method} ${path(':id')} checks the id`, CASES, async () => {
    for (const id of ['a'.repeat(257), '..a', 'a/b', 'a b', 'a?b', 'a\n']) {
      assertRefused(await send(id), field)
    }
    for (const id of ['a'.repeat(256), 'Order_1.2:3=4+5~6-7', '_a', '-a']) {
      const { status } = await send(id)
      assert.ok(status === 401 || status === 404, `${id}: ${status}`)
    }
  })
}

const LISTINGS = ['/productCollection/slug/women/page?', '/productSearch?query=shirt&'] // prettier-ignore
for (const [path, field, min, max] of [
  ...LISTINGS.flatMap((path) => [
    [path, 'page', 1, MAX_PAGE],
    [path, 'limit', 1, 100],
    [path, 'priceMin', 0, MAX_PRICE_IN_CENTS],
    [path, 'priceMax', 0, MAX_PRICE_IN_CENTS],
  ]),
  ['/wishlist?', 'page', 1, MAX_PAGE],
  ['/wishlist?', 'limit', 1, MAX_WISHLIST_ITEMS_PER_PAGE],
  ['/order?', 'limit', 1, MAX_ORDERS_PER_REQUEST],
  ['/order?', 'offset', 0, MAX_ORDERS_OFFSET],
]) {
  test(`${path}${field} is ${min} to ${max}`, CASES, async () => {
    for (const value of [min, max]) {
      const { status, body } = await get(`${path}${field}=${value}`)
      assert.equal(status, 200, `${value}: ${JSON.stringify(body)}`)
    }
    for (const value of [min - 1, max + 1, 1.5, 'x', '1e300']) {
      assertRefused(await get(`${path}${field}=${value}`), field)
    }
  })
}

for (const path of LISTINGS) {
  test(`${path}saleOnly is true or false`, CASES, async () => {
    for (const value of ['true', 'false']) {
      assert.equal((await get(`${path}saleOnly=${value}`)).status, 200, value)
    }
    for (const value of ['yes', '1', 'TRUE', '']) {
      assertRefused(await get(`${path}saleOnly=${value}`), 'saleOnly')
    }
  })

  test(`${path} takes no empty price bound`, CASES, async () => {
    assertRefused(await get(`${path}priceMin=`), 'priceMin')
    assertRefused(await get(`${path}priceMax=`), 'priceMax')
  })
}

test(
  'the wishlist takes the 1000 items its hearts ask for',
  CASES,
  async () => {
    assert.equal((await get('/wishlist?page=1&limit=1000')).status, 200)
  }
)

for (const [route, field] of [
  [(slug) => `/product/slug/${slug}/page`, 'productSlug'],
  [(slug) => `/productCollection/slug/${slug}/page`, 'productCollectionSlug'],
]) {
  test(`${route(':slug')} checks the slug's format`, CASES, async () => {
    for (const slug of ['a"b', 'a\\b', 'a\0b', 'a\nb', 'a'.repeat(256)]) {
      assertRefused(await get(route(encodeURIComponent(slug))), field)
    }
    for (const slug of [
      'grüne-hose',
      'red shirt',
      "men's-shoes",
      '日本',
      'a'.repeat(255),
    ]) {
      // prettier-ignore
      const { status } = await get(route(encodeURIComponent(slug)))
      assert.ok(status === 200 || status === 404, `${slug}: ${status}`)
    }
  })
}

test('a content slug is decoded once more, then checked', CASES, async () => {
  const tooLong = 'a'.repeat(256)
  for (const slug of ['%25', '%25FF', '%2500', '%00', '%2522', tooLong]) {
    const { status, body } = await get(`/content/page/${slug}`)
    assert.equal(status, 404, slug)
    assert.deepEqual(body, { statusCode: 404, message: 'Not Found' })
  }
  for (const [slug, read] of [
    ['%25C3%25BCber', 'über'],
    ['%C3%BCber', 'über'],
    ['help%252Fsizes', 'help/sizes'],
    ['a'.repeat(255), 'a'.repeat(255)],
  ]) {
    const { status, body } = await get(`/content/page/${slug}`)
    assert.equal(status, 200, slug)
    assert.equal(body.slug, read)
  }
})

test('a refused body repeats no key the visitor sent', CASES, async () => {
  const response = await browser(server).send('put', '/bff/cart/fields', {
    fields: { 'jane@x.test': 1 },
  })
  assertRefused(response, 'fields')
  assert.doesNotMatch(JSON.stringify(response.body), /jane/)
})

test('the wishlist takes no item without a product id', CASES, async () => {
  const visitor = browser(server)
  for (const item of [{}, { productId: '' }]) {
    assertRefused(await visitor.send('post', '/bff/wishlist/items', item), 'productId') // prettier-ignore
    assert.equal((await visitor.send('get', '/bff/wishlist')).status, 200)
  }
})

for (const path of ['/cart/items', '/wishlist/items']) {
  test(`${path} bounds the length of its ids`, CASES, async () => {
    const add = async (product, variant) =>
      browser(server).send('post', `/bff${path}`, {
        productId: 'a'.repeat(product),
        variantId: 'a'.repeat(variant),
      })
    assert.equal((await add(256, 255)).body.issues, undefined)
    assertRefused(await add(0, 255), 'productId')
    assertRefused(await add(257, 255), 'productId')
    assertRefused(await add(256, 256), 'variantId')
  })
}

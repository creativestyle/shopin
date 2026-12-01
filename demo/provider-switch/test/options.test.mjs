/**
 * The /setup switcher rows (moved from the storefront's registry test with switcherOptions): every configured
 * category and provider with its label; a provider the selection rules out is disabled with the declared reason;
 * a category nobody can serve is unavailable with the reason.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import view_ from '../dist/view.js'

const { providerView, resolveProviders, switcherOptions } = view_
const part = () => ({ module: class {}, port: Symbol('p') })
const integ = (id, label, provides, requires) => ({
  id,
  label,
  provides,
  requires,
  parts: Object.fromEntries(provides.map((c) => [c, part])),
})
const [shop, local, index] = [
  integ('shop', 'Shop', ['commerce', 'search', 'auth'], {
    search: {
      needs: { commerce: 'shop' },
      reason: 'Shop search reads the shop catalog',
    },
    auth: {
      needs: { commerce: 'shop' },
      reason: 'Shop sign-in uses shop customers',
    },
  }),
  integ('local', 'Local data', ['commerce', 'cms']),
  integ('index', 'Index', ['search'], {
    search: {
      needs: { commerce: 'shop' },
      reason: 'The index is fed from shop',
    },
  }),
]
const lists = {
  commerce: [shop, local],
  search: [shop, index],
  cms: [local],
  auth: [shop],
}
const view = providerView(lists)
const DEFAULT = resolveProviders(view, {}).providers
const ALT = resolveProviders(view, { commerce: 'local' }).providers

test('switching commerce to the alternative leaves categories it rules out unavailable, with the reason', () => {
  const rows = switcherOptions(view, ALT)
  assert.deepEqual(
    rows.filter((r) => r.unavailable).map((r) => [r.category, r.unavailable]),
    [
      ['search', 'Shop search reads the shop catalog'],
      ['auth', 'Shop sign-in uses shop customers'],
    ]
  )
})

test('the result does not depend on list order: a category listed before the one it needs still resolves', () => {
  const reversed = providerView({
    auth: [shop],
    search: [shop, index],
    cms: [local],
    commerce: [shop, local],
  })
  for (const chosen of [{}, { commerce: 'local' }, { search: 'index' }]) {
    assert.deepEqual(
      resolveProviders(reversed, chosen),
      resolveProviders(view, chosen)
    )
  }
  assert.deepEqual(resolveProviders(reversed, {}), {
    providers: { auth: 'shop', search: 'shop', cms: 'local', commerce: 'shop' },
    unavailable: {},
  })
  // the rows keep the list order
  assert.deepEqual(
    switcherOptions(reversed, {}).map((r) => [r.category, r.unavailable]),
    [
      ['auth', undefined],
      ['search', undefined],
      ['cms', undefined],
      ['commerce', undefined],
    ]
  )
})

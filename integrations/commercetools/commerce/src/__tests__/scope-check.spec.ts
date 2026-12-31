import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { Logger } from '@nestjs/common'
import { CommercetoolsCredentialsCheck, missingScopes } from '../scope-check'
import {
  CART_WRITABLE_FIELDS,
  PRODUCT_ATTRIBUTE_GROUPS,
} from '@integrations/commercetools-core'

const config = {
  getOrThrow: (name: string) =>
    ({
      COMMERCETOOLS_PROJECT_KEY: 'shop',
      COMMERCETOOLS_CLIENT_ID: 'id',
      COMMERCETOOLS_CLIENT_SECRET: 'secret',
      COMMERCETOOLS_AUTH_URL: 'https://auth.example',
    })[name],
}

const granted = (...scopes: string[]) =>
  scopes.map((scope) => `${scope}:shop`).join(' ')

// Customer and guest tokens, and the server's own calls: every commercetools shop
const ALWAYS = [
  'view_published_products',
  'manage_my_payments',
  'manage_my_orders',
  'manage_my_profile',
  'manage_my_shopping_lists',
  'create_anonymous_token',
  'view_categories',
  'view_products',
  'view_stores',
  'view_product_selections',
  'view_project_settings',
  'manage_customers',
  'view_customers',
  // a paid cart's order and the payment that paid it, when the provider confirms it, with no shopper session
  'manage_orders',
  'manage_payments',
  'view_payments',
]
// Customers and guests commercetools did not sign in: the project API on their behalf
const OUTSIDE_SIGN_IN = [
  'manage_shopping_lists',
  'view_shipping_methods or view_orders',
  'manage_key_value_documents',
]

describe('commercetools start-up credentials and scope check', () => {
  it("with commercetools' own sign-in only: names the token and server scopes, not the outside sign-in's", () => {
    assert.deepEqual(missingScopes('', 'shop', false), ALWAYS)
    assert.deepEqual(missingScopes(granted(...ALWAYS), 'shop', false), [])
  })

  it('with a sign-in that is not commercetools’ own: names the outside sign-in’s scopes too', () => {
    assert.deepEqual(missingScopes('', 'shop', true), [
      ...ALWAYS,
      ...OUTSIDE_SIGN_IN,
    ])
    assert.deepEqual(
      missingScopes(
        granted(
          ...ALWAYS,
          'manage_shopping_lists',
          'view_orders',
          'manage_key_value_documents'
        ),
        'shop',
        true
      ),
      []
    )
  })

  it('names view_types once the shop declares a cart field', () => {
    const writable = CART_WRITABLE_FIELDS as string[]
    writable.push('giftMessage')
    try {
      assert.deepEqual(missingScopes(granted(...ALWAYS), 'shop', false), [
        'view_types',
      ])
    } finally {
      writable.pop()
    }
  })

  it('names view_attribute_groups once the shop names an attribute group', () => {
    const shown = PRODUCT_ATTRIBUTE_GROUPS as string[]
    shown.push('material')
    try {
      assert.deepEqual(missingScopes(granted(...ALWAYS), 'shop', false), [
        'view_attribute_groups',
      ])
    } finally {
      shown.pop()
    }
  })

  it('manage_project covers everything; a scope of another project does not count', () => {
    assert.deepEqual(missingScopes(granted('manage_project'), 'shop', true), [])
    assert.equal(
      missingScopes('manage_project:other', 'shop', true).length,
      ALWAYS.length + OUTSIDE_SIGN_IN.length
    )
  })

  const check = (answer: unknown) =>
    new CommercetoolsCredentialsCheck(
      config as never,
      { get: async () => answer } as never,
      true
    ).check()
  afterEach(() => mock.restoreAll())
  const silenceWarnings = () => mock.method(Logger.prototype, 'warn', () => {})

  it('accepted credentials pass the check, naming the scopes the client lacks', async () => {
    const warn = silenceWarnings()
    assert.equal(await check({ scope: granted(...ALWAYS) }), true)
    assert.ok(
      calledWith(
        warn,
        (message: unknown) =>
          typeof message === 'string' &&
          message.includes(
            'lacks manage_shopping_lists, view_shipping_methods or view_orders, manage_key_value_documents (project shop)'
          )
      )
    )
  })

  it('rejected credentials fail the check, and are not reported as missing scopes', async () => {
    const warn = silenceWarnings()
    assert.equal(await check('rejected'), false)
    assert.equal(warn.mock.callCount(), 0)
  })

  it('no answer passes the check, and names no missing scope', async () => {
    const warn = silenceWarnings()
    assert.equal(await check(undefined), true)
    assert.equal(warn.mock.callCount(), 0)
  })
})

/**
 * The footer spec's test data: the newsletter sign-up the CMS links to a page of
 * the shop, or none, so the spec skips where the CMS offers no such sign-up.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FooterResponse } from '@core/contracts/content/layout'
import { readNewsletterSignUp, type bffApi } from './bff-api'

/** A BFF api whose footer holds `newsletter`. */
const footerWith = (newsletter?: FooterResponse['newsletter']) =>
  ({
    get: async () => ({ sections: [], legalLinks: [], newsletter }),
  }) as unknown as ReturnType<typeof bffApi>

test('readNewsletterSignUp names a sign-up to a page of the shop', async () => {
  const signUp = await readNewsletterSignUp(
    footerWith({
      title: 'Newsletter',
      description: 'News',
      signUp: { label: 'Sign up', url: '/newsletter', ariaLabel: 'Subscribe' },
    })
  )
  assert.deepEqual(signUp, { name: 'Subscribe', path: '/newsletter' })
})

test('readNewsletterSignUp gives none for a footer without one, or with one elsewhere', async () => {
  for (const signUp of [
    undefined,
    { label: 'Sign up' },
    { label: 'Sign up', url: 'https://example.com/newsletter' },
    { label: 'Sign up', url: '//example.com/newsletter' },
  ]) {
    const footer = footerWith({
      title: 'Newsletter',
      description: 'News',
      signUp,
    })
    assert.equal(await readNewsletterSignUp(footer), undefined)
  }
  assert.equal(await readNewsletterSignUp(footerWith()), undefined)
})

/**
 * The footer spec's test data: the label of the newsletter sign-up button the
 * CMS footer names, or none, so the spec skips where the CMS offers no button.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FooterResponse } from '@core/contracts/content/layout'
import { readNewsletterSignUpLabel, type bffApi } from './bff-api'

/** A BFF api whose footer holds `newsletter`. */
const footerWith = (newsletter?: FooterResponse['newsletter']) =>
  ({
    get: async () => ({ sections: [], legalLinks: [], newsletter }),
  }) as unknown as ReturnType<typeof bffApi>

/** A newsletter block with this sign-up label. */
const newsletter = (signUpLabel?: string) => ({
  title: 'Newsletter',
  description: 'News',
  signUpLabel,
})

test('readNewsletterSignUpLabel gives the label of the sign-up button', async () => {
  assert.equal(
    await readNewsletterSignUpLabel(footerWith(newsletter(' Sign up '))),
    'Sign up'
  )
})

test('readNewsletterSignUpLabel gives none for a footer without a label', async () => {
  for (const footer of [
    footerWith(),
    footerWith(newsletter()),
    footerWith(newsletter('  ')),
  ]) {
    assert.equal(await readNewsletterSignUpLabel(footer), undefined)
  }
})

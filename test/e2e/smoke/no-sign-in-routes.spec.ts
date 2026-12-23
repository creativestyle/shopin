/**
 * A shop without sign-in has no sign-in, sign-up, password or account pages:
 * each answers 404 with the not-found page at its own URL, never by a redirect
 * to a sign-in page it lacks.
 */

import { test } from '../journeys/support/fixtures'
import { expectNotFound } from '../journeys/support/pages'
import { SIGN_IN_ROUTES } from '../journeys/support/test-data'

test.describe('Routes of a shop without sign-in', { tag: '@smoke' }, () => {
  test(
    'the sign-in and account pages answer 404',
    {
      tag: [
        '@desktop',
        '@mobile',
        '@priority-high',
        '@no-sign-in',
        '@unverified',
      ],
    },
    async ({ page }) => {
      for (const path of SIGN_IN_ROUTES) {
        await expectNotFound(page, path)
      }
    }
  )
})

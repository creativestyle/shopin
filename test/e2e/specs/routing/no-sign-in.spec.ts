/**
 * A shop without sign-in, rendered on the server against the recording mock
 * BFF, whose store config says the shop has none and which serves no auth
 * route: no page links to sign-in, sign-up or the account, checkout goes
 * straight to billing, and the sign-in and account pages answer 404
 * themselves rather than by a redirect.
 */

import { test, expect } from '../../fixtures'
import { APP_BASE } from '../../config'
import {
  GERMAN_SIGN_IN_PAGE,
  hrefsIn,
  isSignInPath,
  SIGN_IN_PAGES,
} from '../../helpers/sign-in'

test.describe('A shop without sign-in', () => {
  test('the home page links to no sign-in, sign-up or account page', async ({
    request,
  }) => {
    const response = await request.get('/')
    expect(response.status()).toBe(200)
    const hrefs = hrefsIn(await response.text())

    // The header's other links are there: the scan reads its links
    expect(hrefs).toEqual(expect.arrayContaining(['/cart', '/wishlist']))
    expect(hrefs.filter(isSignInPath)).toEqual([])
  })

  test('checkout goes straight to billing, which links to no sign-in page', async ({
    request,
  }) => {
    const entry = await request.get('/checkout', { maxRedirects: 0 })
    expect(entry.status()).toBe(307)
    expect(new URL(entry.headers()['location'], APP_BASE).pathname).toBe(
      '/checkout/billing'
    )

    const billing = await request.get('/checkout/billing')
    expect(billing.status()).toBe(200)
    const hrefs = hrefsIn(await billing.text())
    expect(hrefs).toContain('/imprint')
    expect(hrefs.filter(isSignInPath)).toEqual([])
  })

  test('the sign-in and account pages answer 404 themselves', async ({
    request,
  }) => {
    for (const path of SIGN_IN_PAGES) {
      const response = await request.get(path, { maxRedirects: 0 })
      expect(response.status(), path).toBe(404)
    }
  })

  test('the German sign-in page answers 404 too', async ({ request }) => {
    const response = await request.get(GERMAN_SIGN_IN_PAGE, {
      maxRedirects: 0,
    })
    expect(response.status()).toBe(404)
  })
})

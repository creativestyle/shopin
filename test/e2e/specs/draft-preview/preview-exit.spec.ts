/**
 * Leaving a preview: /api/draft/exit clears the preview session's cookies and
 * answers 307 to the published page, and a preview page opened with a stale
 * session cookie ends there by itself.
 */

import { test, expect } from '../../fixtures'
import {
  buildDirectPreviewUrl,
  CONTENT_PAGE,
  mintPreviewToken,
  previewCookies,
  publishedHeading,
  setPreviewCookie,
} from '../../helpers'
import { APP_BASE, E2E_DRAFT_SECRET } from '../../config'

const TAGS = ['@desktop', '@no-device-set', '@unverified']

test.describe('Preview exit', { tag: TAGS }, () => {
  test('/api/draft/exit clears the preview cookies and answers 307 to the clean path, with the content query and without __pt', async ({
    context,
  }) => {
    const token = mintPreviewToken()
    // Requests, not a page: an open preview's own requests would set the cookies again
    await context.request.get(
      buildDirectPreviewUrl(CONTENT_PAGE.slug, 'en', token)
    )
    expect(await previewCookies(context)).toHaveLength(2)

    const query = new URLSearchParams({
      locale: 'de',
      slug: 'c/herrenhemden',
      page: '2',
      sort: 'price-asc',
      __pt: token,
    })
    const response = await context.request.get(`/api/draft/exit?${query}`, {
      maxRedirects: 0,
    })

    expect(response.status()).toBe(307)
    expect(response.headers()['location']).toBe(
      '/de/c/herrenhemden?page=2&sort=price-asc'
    )
    expect(await previewCookies(context)).toEqual([])
  })

  test('a preview page opened with a stale preview cookie ends on the live page, the cookie gone', async ({
    page,
    context,
  }) => {
    await setPreviewCookie(context, mintPreviewToken(E2E_DRAFT_SECRET, -1))

    await page.goto(CONTENT_PAGE.previewPath)

    await expect(page).toHaveURL(`${APP_BASE}${CONTENT_PAGE.publishedPath}`)
    await expect(publishedHeading(page, CONTENT_PAGE.slug)).toBeVisible()
    expect(await previewCookies(context)).toEqual([])
  })
})

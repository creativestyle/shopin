/**
 * @jest-environment node
 */
import { NextRequest, NextResponse } from 'next/server'
import { createDraftToken } from '@core/draft-token'

// A shop whose CMS has no preview (or no CMS at all)
jest.mock('@/lib/integrations.generated', () => ({ cmsPreview: null }))
jest.mock('next-intl/middleware', () => ({
  __esModule: true,
  default: () => () => NextResponse.next(),
}))
jest.mock('@/lib/draft-mode', () => {
  const { verifyDraftToken } = require('@core/draft-token')
  return {
    DRAFT_COOKIE_MAX_AGE_SEC: 3600,
    isSiteHttps: () => false,
    isPreviewTokenValid: (token: string | undefined) =>
      !!token && verifyDraftToken(token, 'proxy-test-secret', 3600),
  }
})

import proxy from '../proxy'

it('lets only the shop frame a preview page when no CMS has a preview', () => {
  const token = createDraftToken('proxy-test-secret', 1800)
  const res = proxy(
    new NextRequest(`http://localhost/preview/slug?__pt=${token}`)
  )
  expect(res.headers.get('content-security-policy')).toBe(
    "frame-ancestors 'self'"
  )
})

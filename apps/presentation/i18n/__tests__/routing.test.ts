/**
 * @jest-environment node
 *
 * Runs the real next-intl middleware with our routing (the proxy tests mock it).
 */
import { NextRequest } from 'next/server'
import createMiddleware from 'next-intl/middleware'
import { routing } from '../routing'

const intlMiddleware = createMiddleware(routing)

function forgedRequest(path: string): NextRequest {
  return new NextRequest(`http://shop.example${path}`, {
    headers: {
      'x-forwarded-host': 'evil.example',
      'x-forwarded-proto': 'http',
    },
  })
}

describe('next-intl middleware with our routing', () => {
  it.each(['/', '/de', '/de/some-page'])(
    'sends no Link header built from a forged x-forwarded-host on %s',
    (path) => {
      expect(intlMiddleware(forgedRequest(path)).headers.get('link')).toBeNull()
    }
  )
})

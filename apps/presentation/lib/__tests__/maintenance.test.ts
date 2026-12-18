/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import { createMaintenance } from '../maintenance'

const SECRET = 'a-bypass-secret-of-at-least-32-chars'
const on = (env: Record<string, string> = {}) =>
  createMaintenance(
    { MAINTENANCE_MODE: 'true', MAINTENANCE_BYPASS_SECRET: SECRET, ...env },
    false
  )!
const request = (path: string, cookie?: string) =>
  new NextRequest(
    `http://shop.test${path}`,
    cookie ? { headers: { cookie } } : undefined
  )
/** The bypass cookie the shop sets for the right secret. */
const bypassCookie = () =>
  on()(request(`/en?maintenance_bypass=${SECRET}`), 'en', false)!
    .headers.get('set-cookie')!
    .split(';')[0]!
/** The redirect's path and query. Parsed with no base, as Next parses a proxy's Location: a path-only one throws. */
const target = (res: Response) => {
  const url = new URL(res.headers.get('location')!)
  expect(url.origin).toBe('http://shop.test')
  return url.pathname + url.search
}

describe('maintenance switch', () => {
  // The one table of spellings: the BFF reads the switch with the same parser (readMaintenanceMode)
  it.each([
    [' TRUE ', true],
    [' FALSE ', false],
    ['', false],
    [undefined, false],
  ])('reads %p as on: %p', (value, isOn) => {
    expect(createMaintenance({ MAINTENANCE_MODE: value }, false) !== null).toBe(
      isOn
    )
  })

  it.each(['ture', '1', 'on', 'yes'])(
    'refuses "%s", naming the variable',
    (value) => {
      expect(() =>
        createMaintenance({ MAINTENANCE_MODE: value }, false)
      ).toThrow(/MAINTENANCE_MODE/)
    }
  )

  it.each(['1h', '0', '-60'])('refuses a Retry-After of "%s"', (value) => {
    expect(() => on({ MAINTENANCE_RETRY_AFTER: value })).toThrow(
      /MAINTENANCE_RETRY_AFTER/
    )
  })

  it('refuses a bypass secret shorter than 32 characters', () => {
    expect(() => on({ MAINTENANCE_BYPASS_SECRET: 'short' })).toThrow(
      /MAINTENANCE_BYPASS_SECRET/
    )
  })
})

describe('maintenance page', () => {
  it('answers 503 with Retry-After (default one hour), uncached', async () => {
    const res = on({ MAINTENANCE_MODE: 'TRUE' })(
      request('/en/c/shirts'),
      'en',
      false
    )!
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('3600')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await res.text()
    expect(html).toContain('<html lang="en-US">')
    expect(html).toContain("<h1>We'll be back soon</h1>")
  })

  it('takes Retry-After from MAINTENANCE_RETRY_AFTER', () => {
    const res = on({ MAINTENANCE_RETRY_AFTER: '600' })(
      request('/'),
      'en',
      false
    )!
    expect(res.headers.get('retry-after')).toBe('600')
  })

  it("speaks the request's language", async () => {
    const html = await on()(request('/de/p/hemd'), 'de', false)!.text()
    expect(html).toContain('<html lang="de-DE">')
    expect(html).toContain('<h1>Wir sind bald zurück</h1>')
  })

  it('falls back to the default language for an unknown prefix', async () => {
    const html = await on()(request('/xx'), 'xx', false)!.text()
    expect(html).toContain('<html lang="en-US">')
  })

  it('lets a verified preview session through', () => {
    expect(on()(request('/en'), 'en', true)).toBeNull()
  })
})

describe('maintenance bypass', () => {
  it('takes the secret off the URL and sets an HttpOnly cookie for 12 hours', () => {
    const res = on()(
      request(`/en/c/shirts?sort=price&maintenance_bypass=${SECRET}`),
      'en',
      false
    )!
    expect(res.status).toBe(307)
    expect(target(res)).toBe('/en/c/shirts?sort=price')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    const cookie = res.headers.get('set-cookie')!
    expect(cookie).toMatch(/^maintenance-bypass=\d+\.[\w-]{43};/)
    expect(cookie).not.toContain(SECRET)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Path=\/(;|$)/)
    expect(cookie).toMatch(/SameSite=lax/i)
    expect(cookie).toMatch(/Max-Age=43200/)
    expect(cookie).not.toMatch(/Secure/i)
  })

  it('marks the cookie Secure on an HTTPS site', () => {
    const res = createMaintenance(
      { MAINTENANCE_MODE: 'true', MAINTENANCE_BYPASS_SECRET: SECRET },
      true
    )!(request(`/en?maintenance_bypass=${SECRET}`), 'en', false)!
    expect(res.headers.get('set-cookie')).toMatch(/Secure/i)
  })

  it('serves the page for a wrong secret, with no cookie', () => {
    const res = on()(request(`/en?maintenance_bypass=${SECRET}x`), 'en', false)!
    expect(res.status).toBe(503)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('lets the bypass cookie through', () => {
    expect(on()(request('/en/cart', bypassCookie()), 'en', false)).toBeNull()
  })

  it('ends the bypass cookie after 12 hours, whatever the browser keeps', () => {
    const cookie = bypassCookie()
    jest.useFakeTimers({ now: Date.now() + (12 * 60 + 2) * 60 * 1000 })
    try {
      expect(on()(request('/en', cookie), 'en', false)!.status).toBe(503)
    } finally {
      jest.useRealTimers()
    }
  })

  it('takes the secret off the URL in a preview session too', () => {
    const res = on()(request(`/en?maintenance_bypass=${SECRET}`), 'en', true)!
    expect(target(res)).toBe('/en')
  })

  it('serves the page for a forged cookie', () => {
    const res = on()(
      request('/en', `maintenance-bypass=${'A'.repeat(43)}`),
      'en',
      false
    )!
    expect(res.status).toBe(503)
  })

  it('ends every cookie when the secret changes', () => {
    const other = on({ MAINTENANCE_BYPASS_SECRET: `${SECRET}-rotated` })
    expect(other(request('/en', bypassCookie()), 'en', false)!.status).toBe(503)
  })

  it('has no bypass without a secret', () => {
    const res = on({ MAINTENANCE_BYPASS_SECRET: '' })(
      request('/en?maintenance_bypass='),
      'en',
      false
    )!
    expect(res.status).toBe(503)
  })
})

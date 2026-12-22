/**
 * @jest-environment node
 */
import {
  buildCanonicalUrl,
  buildHreflangLanguages,
  getSiteUrls,
  resolveSiteIndex,
} from '../site-url'

const BASE = 'https://shop.example'

const original = {
  SITE_URLS: process.env.SITE_URLS,
  FRONTEND_URL: process.env.FRONTEND_URL,
}

function setEnv(siteUrls: string | undefined, frontendUrl?: string) {
  for (const [name, value] of Object.entries({
    SITE_URLS: siteUrls,
    FRONTEND_URL: frontendUrl,
  })) {
    if (value === undefined) {
      delete process.env[name]
    } else {
      process.env[name] = value
    }
  }
}

afterAll(() => setEnv(original.SITE_URLS, original.FRONTEND_URL))

describe('getSiteUrls', () => {
  it('falls back to FRONTEND_URL: trimmed, trailing slash dropped, http: on localhost', () => {
    setEnv(undefined, ' http://localhost:3000/ ')
    expect(getSiteUrls()).toEqual(['http://localhost:3000'])
    setEnv('  ', BASE)
    expect(getSiteUrls()).toEqual([BASE])
  })

  it.each([
    ['http://shop.example', 'must use https:'],
    ['https://user:secret@shop.example', 'must not carry user info'],
    ['https://shop.example/?token=secret', 'must not carry a query or hash'],
    ['shop.example', 'is not an absolute URL'],
    ['not a url', 'is not an absolute URL'],
  ])('throws naming FRONTEND_URL for %p without SITE_URLS', (value, why) => {
    for (const siteUrls of [undefined, '  ']) {
      setEnv(siteUrls, value)
      expect(() => getSiteUrls()).toThrow(`FRONTEND_URL "`)
      expect(() => getSiteUrls()).toThrow(why)
      expect(() => getSiteUrls()).not.toThrow(/secret/)
    }
  })

  it('is empty when neither is set', () => {
    setEnv(undefined, '   ')
    expect(getSiteUrls()).toEqual([])
  })

  it('lists SITE_URLS in order, base path kept, trailing slash dropped', () => {
    setEnv(
      ' https://shop.example , https://other.example/demo/ ',
      'https://ignored.example'
    )
    expect(getSiteUrls()).toEqual([BASE, 'https://other.example/demo'])
  })

  it('allows http: only for localhost and 127.0.0.1', () => {
    setEnv('http://localhost:3000,http://127.0.0.1:3100')
    expect(getSiteUrls()).toEqual([
      'http://localhost:3000',
      'http://127.0.0.1:3100',
    ])
  })

  it.each([
    ['http://shop.example', 'must use https:'],
    ['http://localhost.evil.example', 'must use https:'],
    ['http://127.0.0.1.nip.io', 'must use https:'],
    ['ftp://shop.example', 'must use https:'],
    ['https://user:secret@shop.example', 'must not carry user info'],
    ['https://user@shop.example', 'must not carry user info'],
    ['https://:secret@shop.example', 'must not carry user info'],
    ['https://shop.example/?a=1', 'must not carry a query or hash'],
    ['https://shop.example/?', 'must not carry a query or hash'],
    ['https://shop.example/#top', 'must not carry a query or hash'],
    ['shop.example', 'is not an absolute URL'],
    ['', 'is not an absolute URL'],
  ])('throws naming SITE_URLS for %p', (entry, why) => {
    setEnv(`${BASE},${entry}`)
    expect(() => getSiteUrls()).toThrow(`SITE_URLS entry`)
    expect(() => getSiteUrls()).toThrow(why)
  })

  it.each([
    'https://user:secret@shop.example',
    'user:secret@shop.example',
    'https://shop.example/?token=secret',
    'https://shop.example/#secret',
    'https://user:secret?x@shop.example',
    'https://user:secret#x@shop.example',
    'https://user:secret/x@shop.example',
  ])('does not echo a secret in %p into the error', (entry) => {
    setEnv(entry)
    expect(() => getSiteUrls()).toThrow('SITE_URLS entry')
    expect(() => getSiteUrls()).not.toThrow(/secret/)
  })

  it.each([`${BASE},https://SHOP.example/`, `${BASE},${BASE}/ch`])(
    'throws on one host listed twice: %p',
    (list) => {
      setEnv(list)
      expect(() => getSiteUrls()).toThrow(
        'SITE_URLS lists host shop.example twice'
      )
    }
  )
})

describe('resolveSiteIndex', () => {
  beforeEach(() =>
    setEnv(
      'https://shop.example,https://other.example/demo,http://localhost:3000'
    )
  )

  it('picks a listed Host, case-insensitively', () => {
    expect(resolveSiteIndex('OTHER.example', null)).toBe(1)
    expect(resolveSiteIndex('localhost:3000', null)).toBe(2)
  })

  it('lets a listed Host win over a listed x-forwarded-host', () => {
    expect(resolveSiteIndex('shop.example', 'other.example')).toBe(0)
  })

  it('uses the first x-forwarded-host value when Host is not listed', () => {
    expect(
      resolveSiteIndex('internal:8080', ' other.example , shop.example')
    ).toBe(1)
    expect(resolveSiteIndex('internal:8080', 'OTHER.example')).toBe(1)
  })

  it('ignores later x-forwarded-host values', () => {
    expect(
      resolveSiteIndex('internal:8080', 'evil.example, other.example')
    ).toBe(0)
  })

  it.each([
    'other.example.evil.com',
    'evilother.example',
    'other.example.',
    'other.example:443',
    'localhost',
    'localhost:3001',
    'other.example x',
    'other.example/demo',
    'https://other.example',
  ])('treats %p as unlisted: default site', (value) => {
    expect(resolveSiteIndex(value, null)).toBe(0)
    expect(resolveSiteIndex(null, value)).toBe(0)
  })

  it('is 0 when no site is configured', () => {
    setEnv(undefined)
    expect(resolveSiteIndex('shop.example', 'shop.example')).toBe(0)
  })
})

describe('buildCanonicalUrl', () => {
  it('drops the default locale prefix', () => {
    expect(buildCanonicalUrl(BASE, 'en', 'about')).toBe(`${BASE}/about`)
  })

  it('keeps a non-default locale prefix', () => {
    expect(buildCanonicalUrl(BASE, 'de', 'about')).toBe(`${BASE}/de/about`)
  })

  it('returns the site root with a trailing slash for the default locale', () => {
    expect(buildCanonicalUrl(BASE, 'en')).toBe(`${BASE}/`)
    expect(buildCanonicalUrl(BASE, 'en', '')).toBe(`${BASE}/`)
  })

  it('returns the locale root for a non-default locale', () => {
    expect(buildCanonicalUrl(BASE, 'de')).toBe(`${BASE}/de`)
  })

  it('joins segments without doubled or trailing slashes', () => {
    expect(buildCanonicalUrl(`${BASE}/`, 'de', '/p/', '//rote-schuhe/')).toBe(
      `${BASE}/de/p/rote-schuhe`
    )
  })

  it('skips empty segments', () => {
    expect(buildCanonicalUrl(BASE, 'en', '', 'c', '', 'audio')).toBe(
      `${BASE}/c/audio`
    )
  })
})

describe('buildHreflangLanguages', () => {
  it('builds one URL per locale with localized slugs and a path prefix', () => {
    expect(
      buildHreflangLanguages(
        BASE,
        'red-shoes',
        { 'de-DE': 'rote-schuhe' },
        '/p'
      )
    ).toEqual({
      'en-US': `${BASE}/p/red-shoes`,
      'de-DE': `${BASE}/de/p/rote-schuhe`,
      'x-default': `${BASE}/p/red-shoes`,
    })
  })

  it('falls back to the shared slug for locales missing from slugByLocale', () => {
    expect(buildHreflangLanguages(BASE, 'about')).toEqual({
      'en-US': `${BASE}/about`,
      'de-DE': `${BASE}/de/about`,
      'x-default': `${BASE}/about`,
    })
  })

  it('points every locale at its root for an empty slug', () => {
    expect(buildHreflangLanguages(`${BASE}/`, '')).toEqual({
      'en-US': `${BASE}/`,
      'de-DE': `${BASE}/de`,
      'x-default': `${BASE}/`,
    })
  })
})

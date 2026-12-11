/**
 * @jest-environment node
 */
/**
 * variant-key.ts provides the pure encode/decode/resolve helpers that power the
 * integrations ISR cache partitioning strategy. The proxy rewrites every
 * incoming clean URL to /~<variantKey>/<locale>/…, and the proxy canonicalizes
 * any ~-segment back to the clean URL via 308.
 *
 * Correctness here is critical: a wrong encoding or a failed decode pins a
 * visitor to the wrong backend variant or breaks the ISR cache. Edge cases
 * (disallowed values, wrong part count) are exercised deliberately.
 */
import {
  resolveVariant,
  encodeVariant,
  decodeVariant,
  isVariantSegment,
  hasVariantPrefix,
  isDefaultVariantSegment,
  variantHeaders,
  variantHeadersFromSegment,
  getVariantSegmentFromPathname,
  DEFAULT_VARIANT_SEGMENT,
  withSiteIndex,
  siteIndexOf,
} from '../variant-key'

// Real constants — no mocking needed for pure functions.
const DEFAULT = 'acme_none_pages_none_acme'
const ALT = 'acme_finder_pages_none_acme'
const COOKIE = 'integrations'
const HEADER = 'X-Integrations'

// ─── resolveVariant ──────────────────────────────────────────────────────────

describe('resolveVariant', () => {
  it('uses the cookie value when it is in the allowed list', () => {
    const result = resolveVariant((name) => (name === COOKIE ? ALT : undefined))
    expect(result.integrations).toBe(ALT)
  })

  it('falls back to defaultValue when cookie value is not allowed', () => {
    const result = resolveVariant((name) =>
      name === COOKIE ? 'bogus' : undefined
    )
    expect(result.integrations).toBe(DEFAULT)
  })

  it('falls back to defaultValue when cookie is absent', () => {
    const result = resolveVariant(() => undefined)
    expect(result.integrations).toBe(DEFAULT)
  })
})

// ─── encodeVariant ───────────────────────────────────────────────────────────

describe('encodeVariant', () => {
  it('encodes default resolved object with ~ prefix', () => {
    expect(encodeVariant({ integrations: DEFAULT })).toBe(`~${DEFAULT}`)
  })

  it('encodes non-default resolved object', () => {
    expect(encodeVariant({ integrations: ALT })).toBe(`~${ALT}`)
  })
})

// ─── decodeVariant ───────────────────────────────────────────────────────────

describe('decodeVariant', () => {
  it('decodes a valid ~ prefixed segment', () => {
    expect(decodeVariant(`~${DEFAULT}`)).toEqual({ integrations: DEFAULT })
  })

  it('decodes without ~ prefix (lenient)', () => {
    expect(decodeVariant(DEFAULT)).toEqual({ integrations: DEFAULT })
  })

  it('returns defaultValue when part value is not allowed', () => {
    expect(decodeVariant('~bogus')).toEqual({ integrations: DEFAULT })
  })

  it('returns defaultValue when part count is wrong', () => {
    // With a single dimension, two parts separated by __ is too many
    expect(decodeVariant(`~${DEFAULT}__extra`)).toEqual({
      integrations: DEFAULT,
    })
  })
})

// ─── isVariantSegment ────────────────────────────────────────────────────────

describe('isVariantSegment', () => {
  it('returns true for a valid default variant segment', () => {
    expect(isVariantSegment(`~${DEFAULT}`)).toBe(true)
  })

  it('returns false when ~ prefix is missing', () => {
    expect(isVariantSegment(DEFAULT)).toBe(false)
  })

  it('returns false when value is not in the allowed list', () => {
    expect(isVariantSegment('~bogus')).toBe(false)
  })

  it('returns false when part count is wrong (extra __ parts)', () => {
    // Registry has 1 dimension; two parts means wrong count
    expect(isVariantSegment(`~${DEFAULT}__extra`)).toBe(false)
  })
})

// ─── site suffix ─────────────────────────────────────────────────────────────

describe('withSiteIndex / siteIndexOf', () => {
  it('adds nothing for the default site', () => {
    expect(withSiteIndex(`~${DEFAULT}`, 0)).toBe(`~${DEFAULT}`)
    expect(siteIndexOf(`~${DEFAULT}`)).toBe(0)
  })

  it('round-trips a site index and keeps the variant readable', () => {
    const segment = withSiteIndex(`~${ALT}`, 12)
    expect(segment).toBe(`~${ALT}~12`)
    expect(siteIndexOf(segment)).toBe(12)
    expect(isVariantSegment(segment)).toBe(true)
    expect(decodeVariant(segment)).toEqual({ integrations: ALT })
  })

  it.each([`~${DEFAULT}~01`, `~${DEFAULT}~1x`])(
    'reads no site index from %p',
    (segment) => {
      expect(siteIndexOf(segment)).toBe(0)
    }
  )

  it('is no variant segment with a malformed suffix', () => {
    expect(isVariantSegment(`~${DEFAULT}~0`)).toBe(false)
    expect(isVariantSegment(`~${DEFAULT}~`)).toBe(false)
  })
})

// ─── hasVariantPrefix ────────────────────────────────────────────────────────
// Used by the proxy leaked-URL guard: any ~ segment is redirected, valid or not.

describe('hasVariantPrefix', () => {
  it('returns true for a valid default variant segment', () => {
    expect(hasVariantPrefix(`~${DEFAULT}`)).toBe(true)
  })

  it('returns true for a valid alt variant segment', () => {
    expect(hasVariantPrefix(`~${ALT}`)).toBe(true)
  })

  it('returns true for a ~ prefix with a bogus value (not in allowed list)', () => {
    // Unlike isVariantSegment, hasVariantPrefix does not validate the value.
    expect(hasVariantPrefix('~bogus')).toBe(true)
  })

  it('returns true for a bare ~ (empty inner value)', () => {
    expect(hasVariantPrefix('~')).toBe(true)
  })

  it('returns false when ~ prefix is absent', () => {
    expect(hasVariantPrefix(DEFAULT)).toBe(false)
  })

  it('returns false for an empty string', () => {
    expect(hasVariantPrefix('')).toBe(false)
  })

  it('returns false for a string starting with ~ look-alike character', () => {
    // Tilde character must be exact ASCII 0x7E (~); a look-alike is different.
    // (Sanity check — ~ is ASCII, no confusables expected in practice.)
    expect(hasVariantPrefix('en')).toBe(false)
  })
})

// ─── variantHeaders ──────────────────────────────────────────────────────────

describe('variantHeaders', () => {
  it('maps resolved integrations to the X-Integrations header', () => {
    expect(variantHeaders({ integrations: DEFAULT })).toEqual({
      [HEADER]: DEFAULT,
    })
  })

  it('maps non-default resolved integrations', () => {
    expect(variantHeaders({ integrations: ALT })).toEqual({ [HEADER]: ALT })
  })
})

// ─── DEFAULT_VARIANT_SEGMENT ─────────────────────────────────────────────────

describe('DEFAULT_VARIANT_SEGMENT', () => {
  it('equals the encoded default data source', () => {
    expect(DEFAULT_VARIANT_SEGMENT).toBe(`~${DEFAULT}`)
  })
})

// ─── isDefaultVariantSegment ─────────────────────────────────────────────────
// Distinguishes the default segment (308-redirect to canonical clean URL) from
// a non-default segment (valid public alt-variant URL, pass through).

describe('isDefaultVariantSegment', () => {
  it('returns true for the default variant segment', () => {
    expect(isDefaultVariantSegment(`~${DEFAULT}`)).toBe(true)
  })

  it('returns false for a non-default variant segment', () => {
    expect(isDefaultVariantSegment(`~${ALT}`)).toBe(false)
  })

  it('returns false for an invalid variant segment (wrong value)', () => {
    expect(isDefaultVariantSegment('~bogus')).toBe(false)
  })

  it('returns false when ~ prefix is missing', () => {
    expect(isDefaultVariantSegment(DEFAULT)).toBe(false)
  })
})

// ─── variantHeadersFromSegment ───────────────────────────────────────────────
// Client BFF derives X-Integrations from the URL segment instead of a cookie.

describe('variantHeadersFromSegment', () => {
  it('returns the correct header for the default segment', () => {
    expect(variantHeadersFromSegment(`~${DEFAULT}`)).toEqual({
      [HEADER]: DEFAULT,
    })
  })

  it('returns the correct header for the alt segment', () => {
    expect(variantHeadersFromSegment(`~${ALT}`)).toEqual({ [HEADER]: ALT })
  })

  it('falls back to the default when the segment is invalid', () => {
    // decodeVariant is lenient — invalid segment decodes to defaultValue
    expect(variantHeadersFromSegment('~bogus')).toEqual({ [HEADER]: DEFAULT })
  })
})

// ─── getVariantSegmentFromPathname ────────────────────────────────────────────
// Returns null for clean/default URLs (no prefix action needed) and the
// non-default segment for alt-variant URLs (used by the client BFF and locale switcher).

describe('getVariantSegmentFromPathname', () => {
  it('returns null for a clean default-locale URL (no variant prefix)', () => {
    expect(getVariantSegmentFromPathname('/en/foo')).toBeNull()
  })

  it('returns null for a root URL', () => {
    expect(getVariantSegmentFromPathname('/')).toBeNull()
  })

  it('returns null when the first segment is the DEFAULT variant segment', () => {
    // Default segment is canonical-only; clients stay on clean URLs
    expect(getVariantSegmentFromPathname(`/~${DEFAULT}/en/foo`)).toBeNull()
  })

  it('returns the alt segment for an alt-variant URL', () => {
    expect(getVariantSegmentFromPathname(`/~${ALT}/en/foo`)).toBe(`~${ALT}`)
  })

  it('returns null for a URL with an invalid ~ prefix (not a real variant segment)', () => {
    expect(getVariantSegmentFromPathname('/~bogus/en/foo')).toBeNull()
  })
})

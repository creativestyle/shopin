/**
 * @jest-environment node
 */
import { bffFetch } from '../core/bff-fetch'
import { getNetworkErrorCode } from '../utils/bff-unreachable-error'
import { AcceptLanguageUtils } from '@core/i18n'
import { I18N_CONFIG, DRAFT_MODE_HEADER } from '@config/constants'

jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
    toString: (): string => '',
  }),
}))

// No variant-key mock needed — bffFetch no longer imports from variant-key.

function mockFetch() {
  return global.fetch as jest.MockedFunction<typeof fetch>
}

function lastCallUrl(): string {
  return (mockFetch().mock.lastCall?.[0] as Request).url
}

function lastCallHeaders(): Record<string, string> {
  const raw = (mockFetch().mock.lastCall?.[1]?.headers ?? {}) as Record<
    string,
    string
  >
  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v])
  )
}

function lastCallOpts(): RequestInit {
  return mockFetch().mock.lastCall?.[1] ?? {}
}

describe('bffFetch', () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    global.fetch = jest.fn(async () => new Response('{}'))
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete process.env.NEXT_PUBLIC_BFF_EXTERNAL_URL
  })

  describe('URL construction', () => {
    it('strips trailing slash from base', async () => {
      await bffFetch('http://bff/', 'nav')
      expect(lastCallUrl()).toBe('http://bff/nav')
    })

    it('adds leading slash to path when missing', async () => {
      await bffFetch('http://bff', 'nav/items')
      expect(lastCallUrl()).toBe('http://bff/nav/items')
    })

    it('does not double-slash when path already has leading slash', async () => {
      await bffFetch('http://bff', '/nav')
      expect(lastCallUrl()).toBe('http://bff/nav')
    })

    it('does not modify the URL when locale is provided', async () => {
      await bffFetch('http://bff', '/content/footer', {}, 'de')
      expect(lastCallUrl()).toBe('http://bff/content/footer')
    })

    it('does not modify the URL when next.revalidate is set', async () => {
      await bffFetch(
        'http://bff',
        '/content/footer',
        { next: { revalidate: 3600 } } as RequestInit,
        'de'
      )
      expect(lastCallUrl()).toBe('http://bff/content/footer')
    })

    it('preserves existing query params', async () => {
      await bffFetch(
        'http://bff',
        '/content/page?slug=foo',
        { next: { revalidate: 3600 } } as RequestInit,
        'en'
      )
      expect(lastCallUrl()).toBe('http://bff/content/page?slug=foo')
    })
  })

  describe('Accept-Language header', () => {
    it('converts URL prefix to RFC tag', async () => {
      await bffFetch('http://bff', 'nav', {}, 'de')
      expect(lastCallHeaders()['accept-language']).toBe(
        AcceptLanguageUtils.buildClientAcceptLanguageHeader('de-DE')
      )
    })

    it('falls back to default locale when none provided', async () => {
      await bffFetch('http://bff', 'nav')
      expect(lastCallHeaders()['accept-language']).toBe(
        AcceptLanguageUtils.buildClientAcceptLanguageHeader(
          I18N_CONFIG.defaultLocale
        )
      )
    })
  })

  describe('header merge', () => {
    it('caller headers take precedence over defaults', async () => {
      await bffFetch('http://bff', 'nav', {
        headers: { 'Content-Type': 'text/plain' },
      })
      expect(lastCallHeaders()['content-type']).toBe('text/plain')
    })
  })

  describe('credentials', () => {
    it('includes credentials when base URL matches NEXT_PUBLIC_BFF_EXTERNAL_URL origin', async () => {
      process.env.NEXT_PUBLIC_BFF_EXTERNAL_URL = 'http://bff:4000/bff'
      await bffFetch('http://bff:4000', 'nav')
      expect(lastCallOpts().credentials).toBe('include')
    })

    it('omits credentials when URL origin does not match', async () => {
      process.env.NEXT_PUBLIC_BFF_EXTERNAL_URL = 'http://bff:4000/bff'
      await bffFetch('http://other:9000', 'nav')
      expect(lastCallOpts().credentials).toBeUndefined()
    })
  })

  describe('draft mode', () => {
    it('adds draft mode header when draftToken is set', async () => {
      await bffFetch('http://bff', 'nav', { draftToken: 'signed-draft-token' })
      expect(lastCallHeaders()[DRAFT_MODE_HEADER]).toBe('signed-draft-token')
    })

    it('omits draft mode header when draftToken is absent', async () => {
      await bffFetch('http://bff', 'nav')
      expect(lastCallHeaders()[DRAFT_MODE_HEADER]).toBeUndefined()
    })
  })

  describe('timeout', () => {
    afterEach(() => jest.restoreAllMocks())

    /** Stands in for AbortSignal.timeout: `end` lets the time run out. */
    function clock() {
      const controller = new AbortController()
      const timeout = jest
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(controller.signal)
      const end = () =>
        controller.abort(new DOMException('timed out', 'TimeoutError'))
      return { timeout, end }
    }

    /** A BFF that never answers: the call ends only when aborted, the way fetch does. */
    function silentBff() {
      mockFetch().mockImplementation((input, init) => {
        const { signal } = new Request(input, init)
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason))
        )
      })
    }

    it.each([
      [undefined, 20_000],
      ['HEAD', 20_000],
      ['get', 20_000],
      ['POST', 60_000],
      ['PUT', 60_000],
      ['DELETE', 60_000],
    ])('gives method %s %i ms', async (method, ms) => {
      const { timeout } = clock()
      await bffFetch('http://bff', 'nav', method ? { method } : undefined)
      expect(timeout).toHaveBeenCalledWith(ms)
    })

    it('ends a call the BFF never answers as a connection timeout', async () => {
      const { end } = clock()
      silentBff()
      const call = bffFetch('http://bff', 'nav').catch((e: unknown) => e)
      end()
      expect(getNetworkErrorCode(await call)).toBe('ETIMEDOUT')
    })

    it('ends the wait even when the abort never reaches the fetch', async () => {
      const { end } = clock()
      mockFetch().mockReturnValue(new Promise(() => {}))
      const call = bffFetch('http://bff', 'nav').catch((e: unknown) => e)
      end()
      expect(getNetworkErrorCode(await call)).toBe('ETIMEDOUT')
    })

    it('ends a body that stalls after the headers as a connection timeout', async () => {
      const { end } = clock()
      mockFetch().mockResolvedValue(new Response(new ReadableStream()))
      const call = bffFetch('http://bff', 'nav').catch((e: unknown) => e)
      await new Promise(setImmediate)
      end()
      expect(getNetworkErrorCode(await call)).toBe('ETIMEDOUT')
    })

    it('leaves the body for the caller to read', async () => {
      mockFetch().mockResolvedValue(new Response('{"id":"cart"}'))
      const response = await bffFetch('http://bff', 'cart')
      expect(await response.json()).toEqual({ id: 'cart' })
    })

    it('aborts the request itself at the timeout', async () => {
      const { end } = clock()
      await bffFetch('http://bff', 'nav')
      end()
      const [request] = mockFetch().mock.lastCall as [Request]
      expect(request.signal.aborted).toBe(true)
    })

    it('passes no signal in the options, which would end the sharing of identical reads', async () => {
      await bffFetch('http://bff', 'nav')
      expect(lastCallOpts().signal).toBeUndefined()
    })

    it("ends on the caller's own signal with its reason", async () => {
      silentBff()
      const own = new AbortController()
      const call = bffFetch('http://bff', 'nav', { signal: own.signal })
      const left = new Error('left the page')
      own.abort(left)
      await expect(call).rejects.toBe(left)
    })

    it("aborts at the timeout beside the caller's own signal", async () => {
      const { end } = clock()
      const { signal } = new AbortController()
      await bffFetch('http://bff', 'nav', { signal })
      expect(lastCallOpts().signal?.aborted).toBe(false)
      end()
      expect(lastCallOpts().signal?.aborted).toBe(true)
    })

    it('leaves any other failure as it is', async () => {
      const refused = new TypeError('fetch failed')
      mockFetch().mockRejectedValue(refused)
      await expect(bffFetch('http://bff', 'nav')).rejects.toBe(refused)
    })
  })

  describe('variantHeaders option', () => {
    it('sends explicit variantHeaders as-is', async () => {
      // When the [variant] layout (server) or usePathname (client) provides
      // explicit headers, they are forwarded verbatim to the BFF.
      await bffFetch('http://bff', 'nav', {
        variantHeaders: {
          'X-Integrations': 'acme_finder_pages_none_acme',
        },
      })
      expect(lastCallHeaders()['x-integrations']).toBe(
        'acme_finder_pages_none_acme'
      )
    })

    it('omits X-Integrations when variantHeaders is not provided', async () => {
      // No explicit header → BFF defaults to its own default (acme_none_pages_none_acme).
      // The integrations cookie is not read; variant is URL-based now.
      await bffFetch('http://bff', 'nav')
      expect(lastCallHeaders()['x-integrations']).toBeUndefined()
    })
  })
})

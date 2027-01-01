/**
 * @jest-environment node
 */

// Every call the storefront's server makes to the BFF carries BFF_INTERNAL_SECRET, so the BFF does not count page views
// of many shoppers against one limit. Checked on the request that leaves: only `fetch` is replaced.
jest.mock('next-intl/server', () => ({ getLocale: jest.fn() }))
jest.mock('next-intl', () => ({ useLocale: () => 'en' }))
jest.mock('next/navigation', () => ({ usePathname: () => '/en' }))
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useMemo: (create: () => unknown) => create(),
}))
jest.mock('@/lib/logger', () => ({ logger: { error: jest.fn() } }))
jest.mock('@/lib/logger/logger-context', () => ({
  getCorrelationId: async () => 'corr-1',
  isSyntheticRequest: async () => false,
  getRequestLogger: async () => jest.requireMock('@/lib/logger').logger,
}))

import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useBffFetchClient } from '../core/bff-fetch-client'
import { createBffFetchServer } from '../core/bff-fetch-server'
import { createBffFetchWithCookies } from '../core/bff-fetch-server-with-cookies'
import { getServerBffClient } from '../services/server-service'

const SECRET = 'internal-secret'
const HEADER = 'x-bff-internal-secret'
const getLocale = jest.requireMock('next-intl/server').getLocale as jest.Mock
const loggerError = jest.requireMock('@/lib/logger').logger.error as jest.Mock

const originalEnv = process.env
let fetchSpy: jest.SpyInstance

beforeEach(() => {
  process.env = {
    ...originalEnv,
    NEXT_BFF_INTERNAL_URL: 'http://bff-internal/bff',
    BFF_INTERNAL_SECRET: SECRET,
  }
  getLocale.mockResolvedValue('en')
  loggerError.mockClear()
  fetchSpy = jest
    .spyOn(global, 'fetch')
    .mockImplementation(async () => Response.json({}))
})
afterEach(() => {
  process.env = originalEnv
  fetchSpy.mockRestore()
})

/** The secret on the one request `fetch` got, whether as url and options or as a Request. */
function sentSecret(): string | null {
  expect(fetchSpy).toHaveBeenCalledTimes(1)
  return new Request(
    ...(fetchSpy.mock.calls[0] as [string, RequestInit])
  ).headers.get(HEADER)
}

const SERVER_READS: [string, () => Promise<unknown>][] = [
  [
    'a shared read',
    async () => (await createBffFetchServer()).fetch('navigation'),
  ],
  [
    'a shared read with headers of its own',
    async () =>
      (await createBffFetchServer()).fetch('navigation', {
        headers: { 'x-own': '1' },
      }),
  ],
  [
    'a per-shopper read',
    async () => (await createBffFetchWithCookies([])).fetch('cart'),
  ],
  [
    'a translations read',
    async () =>
      (await getServerBffClient('en')).i18nService.getTranslations(
        'en-US',
        'en'
      ),
  ],
]

describe('BFF_INTERNAL_SECRET', () => {
  it.each(SERVER_READS)('goes with %s', async (_name, read) => {
    await read()
    expect(sentSecret()).toBe(SECRET)
  })

  it('leaves shared reads equal, so Next keeps one cached copy of them', async () => {
    await (await createBffFetchServer()).fetch('navigation')
    await (await createBffFetchServer()).fetch('navigation')
    const [first, second] = fetchSpy.mock.calls
    expect(second).toEqual(first)
  })

  it.each([undefined, '', '   '])(
    'sends no header when it is %p',
    async (value) => {
      if (value === undefined) {
        delete process.env.BFF_INTERNAL_SECRET
      } else {
        process.env.BFF_INTERNAL_SECRET = value
      }
      await (await createBffFetchServer()).fetch('navigation')
      expect(sentSecret()).toBeNull()
    }
  )

  it('does not go with a call of the browser client', async () => {
    await useBffFetchClient().fetch('cart')
    expect(sentSecret()).toBeNull()
  })

  it.each([
    ['a shared read', () => createBffFetchServer()],
    ['a per-shopper read', () => createBffFetchWithCookies([])],
  ])(
    'with a line break refuses %s, and neither error nor log quotes it',
    async (_name, create) => {
      process.env.BFF_INTERNAL_SECRET = 'first-half\nsecond-half'

      const error = await create()
        .then((client) => client.fetch('navigation'))
        .catch((thrown: unknown) => thrown)

      expect(String(error)).toContain('BFF_INTERNAL_SECRET')
      expect(String(error)).not.toContain('half')
      expect(JSON.stringify(loggerError.mock.calls)).not.toContain('half')
      expect(fetchSpy).not.toHaveBeenCalled()
    }
  )
})

// An import from bff-fetch that names what it takes, and not `bffFetch`: a constant or a type sends nothing
const NAMES_NO_BFF_FETCH =
  /\{(?![^}]*\bbffFetch\b)[\w\s,:]*\}\s*(from|=\s*await import\()\s*['"][^'"]*\/bff-fetch['"]/g

// Server code finds the BFF only through these names, so a new file here may call it without the secret
it('only the BFF clients know the BFF address or the plain fetch wrapper', () => {
  const root = join(__dirname, '../../..')
  const files = globSync(
    ['*.ts', '{app,components,features,hooks,i18n,lib}/**/*.{ts,tsx}'],
    { cwd: root, exclude: (name) => name === '__tests__' }
  ).filter((file) =>
    /NEXT_BFF_INTERNAL_URL|getBffServerUrl|getBffClientUrl|\/bff-fetch['"]/.test(
      readFileSync(join(root, file), 'utf8').replace(NAMES_NO_BFF_FETCH, '')
    )
  )

  expect(files.sort()).toEqual([
    // The browser's client
    'lib/bff/core/bff-fetch-client.ts',
    // The server's client: createBffFetchServer, which adds the secret
    'lib/bff/core/bff-fetch-server.ts',
    'lib/bff/core/bff-utils-client.ts',
    'lib/bff/core/bff-utils-server.ts',
  ])
})

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseEnv } from 'util'
import { config, installed as shopInstalled } from '@config/shop'
import {
  optionsToken,
  type Category,
  type IntegrationOption,
} from '@core/integration-kit'
import {
  optionProviders,
  resolveIntegrations,
  type InstalledIntegration,
} from './shop'
import { loadEnvFile } from './shop-env'

const installed = (
  id: string,
  category: Category | 'reviews',
  env: string[] = [],
  optionalEnv: string[] = [],
  options: Record<string, IntegrationOption> = {}
): InstalledIntegration => ({
  id,
  integration: {
    descriptor: {
      category,
      name: id,
      description: id,
      env,
      optionalEnv,
      options,
    },
    module: class {},
    port: `${id}-${category}`,
  },
})

const PLATFORM_ENV = ['PLATFORM_CLIENT_ID', 'PLATFORM_CLIENT_SECRET']
const mock = installed('mock', 'commerce')
const ct = installed('platform', 'commerce', PLATFORM_ENV, [
  'PLATFORM_STORE_KEYS',
])
const ctAuth = installed('platform', 'auth', PLATFORM_ENV)
ctAuth.integration.descriptor.requires = { commerce: 'platform' }
const mockAuth = installed('mock', 'auth')

const ids = (integrations: InstalledIntegration[]) =>
  integrations.map(({ id }) => id)

// The committed default serves every category with the mock; a vendor shop needs its values set, not .env.example's
const onTheDefaultShop = shopInstalled.every(({ id }) => id === 'mock')
  ? describe
  : describe.skip

onTheDefaultShop('the default shop', () => {
  it('starts on the values .env.example ships', () => {
    const env = parseEnv(
      readFileSync(join(__dirname, '../../../../.env.example'), 'utf8')
    )
    expect(() => resolveIntegrations(config, shopInstalled, env)).not.toThrow()
  })
})

describe('the variables a configured integration needs, at start', () => {
  it("keeps a shop's own category when a demo leaves a vendor out", () => {
    const shop = resolveIntegrations(
      {
        demo: true,
        categories: ['reviews'],
        commerce: ['platform', 'mock'],
        reviews: 'acme',
      },
      [ct, mock, installed('acme', 'reviews', ['ACME_KEY'])],
      { ACME_KEY: 'key' }
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['mock'])
    expect(shop.shop.own).toEqual({ reviews: ['acme'] })
  })

  it("stops a demo whose own category's integration lacks its variables, naming it", () => {
    expect(() =>
      resolveIntegrations(
        {
          demo: true,
          categories: ['reviews'],
          commerce: 'mock',
          reviews: 'acme',
        },
        [mock, installed('acme', 'reviews', ['ACME_KEY'])],
        {}
      )
    ).toThrow(/reviews "acme" needs ACME_KEY$/m)
  })

  it('stops a shop, naming exactly the unset variables', () => {
    expect(() =>
      resolveIntegrations({ demo: false, commerce: 'platform' }, [ct], {
        PLATFORM_CLIENT_ID: 'id',
      })
    ).toThrow(/commerce "platform" needs PLATFORM_CLIENT_SECRET$/m)
  })

  it('counts an empty variable as unset', () => {
    expect(() =>
      resolveIntegrations({ demo: false, commerce: 'platform' }, [ct], {
        PLATFORM_CLIENT_ID: 'id',
        PLATFORM_CLIENT_SECRET: '',
      })
    ).toThrow(/needs PLATFORM_CLIENT_SECRET$/m)
  })

  it('starts without an optional variable', () => {
    const shop = resolveIntegrations(
      { demo: false, commerce: 'platform' },
      [ct],
      { PLATFORM_CLIENT_ID: 'id', PLATFORM_CLIENT_SECRET: 'secret' }
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['platform'])
  })

  it('leaves the vendor out of a demo and serves the category with the next one', () => {
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: ['platform', 'mock'],
        auth: ['platform', 'mock'],
      },
      [ct, mock, ctAuth, mockAuth],
      {}
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['mock'])
    expect(ids(shop.byCategory.auth)).toEqual(['mock'])
    expect(shop.shop.categories.commerce).toEqual(['mock'])
  })

  it('keeps the options of what a demo serves after leaving a vendor out', () => {
    const storeKeys = { 'en-US': 'us-store' }
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: ['platform', { use: 'other', options: { storeKeys } }],
      },
      [
        ct,
        installed('other', 'commerce', [], [], {
          storeKeys: { description: '' },
        }),
      ],
      {}
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['other'])
    expect(shop.shop.options.commerce).toEqual({ other: { storeKeys } })
  })

  it('leaves out of a demo what requires a vendor left out, and serves the category with the next one', () => {
    const finder = installed('finder', 'search', ['FINDER_KEY'])
    finder.integration.descriptor.requires = { commerce: 'platform' }
    const mockSearch = installed('mock', 'search')
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: ['platform', 'mock'],
        search: ['finder', 'mock'],
      },
      [ct, mock, finder, mockSearch],
      { FINDER_KEY: 'key' }
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['mock'])
    expect(ids(shop.byCategory.search)).toEqual(['mock'])
    // left out for its own variables only: finder's are set
    expect(shop.leftOut).toEqual({ commerce: ['platform'] })
  })

  it('stops a demo whose category has nothing else to serve it', () => {
    expect(() =>
      resolveIntegrations(
        { demo: true, commerce: ['platform'] },
        [ct, mock],
        {}
      )
    ).toThrow(
      /commerce "platform" needs PLATFORM_CLIENT_ID, PLATFORM_CLIENT_SECRET$/m
    )
  })
})

describe('NODE_ENV=production', () => {
  const production = { NODE_ENV: 'production' }
  const asMock = (integration: InstalledIntegration) => ({
    ...integration,
    integration: {
      ...integration.integration,
      descriptor: { ...integration.integration.descriptor, mock: true },
    },
  })
  const real = installed('acme', 'commerce')
  const start = (
    config: object,
    packages: InstalledIntegration[],
    env: Record<string, string> = production
  ) =>
    resolveIntegrations(
      { demo: false, commerce: 'acme', ...config },
      packages,
      env
    )

  const refused: [string, object, InstalledIntegration, RegExp][] = [
    ['the demo', { demo: true }, real, /- the demo \(/],
    ['a mock', {}, asMock(real), /- commerce "acme", a mock integration/],
  ]
  it.each(refused)(
    'refuses %s, naming it and the key',
    (_name, config, pkg, on) => {
      expect(() => start(config, [pkg])).toThrow(on)
      expect(() => start(config, [pkg])).toThrow(
        /set allowDemoInProduction: true in config\/shop\/shopin\.config\.ts/
      )
    }
  )

  it("refuses one mock next to real integrations, a shop's own category included, naming only it", () => {
    const config = { categories: ['reviews'], reviews: 'fake' }
    const packages = [real, asMock(installed('fake', 'reviews'))]
    expect(() => start(config, packages)).toThrow(
      /production on:\n {2}- reviews "fake", a mock integration[^\n]*\nOnly for/
    )
  })

  it.each(refused)('starts on %s with the key', (_name, config, pkg) => {
    const allowed = { ...config, allowDemoInProduction: true }
    expect(ids(start(allowed, [pkg]).all)).toEqual(['acme'])
  })

  it.each(refused)('starts on %s outside production', (_name, config, pkg) => {
    expect(ids(start(config, [pkg], {}).all)).toEqual(['acme'])
  })

  it('starts on real integrations with the demo off', () => {
    expect(ids(start({}, [real]).all)).toEqual(['acme'])
  })
})

describe('the root .env', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shop-env-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    delete process.env.SHOP_ENV_SPEC_A
    delete process.env.SHOP_ENV_SPEC_B
  })

  it('fills what the environment leaves unset; the environment wins', () => {
    const file = join(dir, '.env')
    writeFileSync(file, 'SHOP_ENV_SPEC_A=file\nSHOP_ENV_SPEC_B=file\n')
    process.env.SHOP_ENV_SPEC_A = 'environment'
    loadEnvFile(file)
    expect(process.env.SHOP_ENV_SPEC_A).toBe('environment')
    expect(process.env.SHOP_ENV_SPEC_B).toBe('file')
  })

  it('is optional', () => {
    expect(() => loadEnvFile(join(dir, '.env'))).not.toThrow()
  })
})

describe('optionProviders', () => {
  it("provides each integration the options the shop config gives it, under its port's options token", () => {
    const storeKeys = { 'en-US': 'us-store', 'de-DE': 'eu-store' }
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: [{ use: 'platform', options: { storeKeys } }, 'mock'],
      },
      [
        installed('platform', 'commerce', [], [], {
          storeKeys: { description: '' },
        }),
        mock,
      ]
    )

    expect(optionProviders(shop)).toEqual([
      {
        provide: optionsToken('platform-commerce'),
        useValue: { storeKeys },
      },
      { provide: optionsToken('mock-commerce'), useValue: {} },
    ])
  })

  it('starts without a required option that a variable can give: the integration checks the variable itself', () => {
    const platform = installed('platform', 'commerce', [], [], {
      storeKeys: { description: '', required: true, env: 'STORE_KEYS' },
    })
    expect(() =>
      resolveIntegrations({ demo: false, commerce: 'platform' }, [platform])
    ).not.toThrow()
  })
})

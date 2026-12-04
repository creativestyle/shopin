import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseEnv } from 'util'
import { config, installed as shopInstalled } from '@config/shop'
import type { Category } from '@core/integration-kit'
import { resolveIntegrations, type InstalledIntegration } from './shop'
import { loadEnvFile } from './shop-env'

const installed = (
  id: string,
  category: Category | 'reviews',
  env: string[] = [],
  optionalEnv: string[] = []
): InstalledIntegration => ({
  id,
  integration: {
    descriptor: {
      category,
      name: id,
      description: id,
      env,
      optionalEnv,
      options: {},
    },
    module: class {},
    port: `${id}-${category}`,
  },
})

const CT_ENV = ['CT_CLIENT_ID', 'CT_CLIENT_SECRET']
const mock = installed('mock', 'commerce')
const ct = installed('commercetools', 'commerce', CT_ENV, ['CT_STORE_KEYS'])
const ctAuth = installed('commercetools', 'auth', CT_ENV)
ctAuth.integration.descriptor.requires = { commerce: 'commercetools' }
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
        commerce: ['commercetools', 'mock'],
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
      resolveIntegrations({ demo: false, commerce: 'commercetools' }, [ct], {
        CT_CLIENT_ID: 'id',
      })
    ).toThrow(/commerce "commercetools" needs CT_CLIENT_SECRET$/m)
  })

  it('counts an empty variable as unset', () => {
    expect(() =>
      resolveIntegrations({ demo: false, commerce: 'commercetools' }, [ct], {
        CT_CLIENT_ID: 'id',
        CT_CLIENT_SECRET: '',
      })
    ).toThrow(/needs CT_CLIENT_SECRET$/m)
  })

  it('starts without an optional variable', () => {
    const shop = resolveIntegrations(
      { demo: false, commerce: 'commercetools' },
      [ct],
      { CT_CLIENT_ID: 'id', CT_CLIENT_SECRET: 'secret' }
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['commercetools'])
  })

  it('leaves the vendor out of a demo and serves the category with the next one', () => {
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: ['commercetools', 'mock'],
        auth: ['commercetools', 'mock'],
      },
      [ct, mock, ctAuth, mockAuth],
      {}
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['mock'])
    expect(ids(shop.byCategory.auth)).toEqual(['mock'])
    expect(shop.shop.categories.commerce).toEqual(['mock'])
  })

  it('leaves out of a demo what requires a vendor left out, and serves the category with the next one', () => {
    const algolia = installed('algolia', 'search', ['ALGOLIA_KEY'])
    algolia.integration.descriptor.requires = { commerce: 'commercetools' }
    const mockSearch = installed('mock', 'search')
    const shop = resolveIntegrations(
      {
        demo: true,
        commerce: ['commercetools', 'mock'],
        search: ['algolia', 'mock'],
      },
      [ct, mock, algolia, mockSearch],
      { ALGOLIA_KEY: 'key' }
    )
    expect(ids(shop.byCategory.commerce)).toEqual(['mock'])
    expect(ids(shop.byCategory.search)).toEqual(['mock'])
  })

  it('stops a demo whose category has nothing else to serve it', () => {
    expect(() =>
      resolveIntegrations(
        { demo: true, commerce: ['commercetools'] },
        [ct, mock],
        {}
      )
    ).toThrow(/commerce "commercetools" needs CT_CLIENT_ID, CT_CLIENT_SECRET$/m)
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

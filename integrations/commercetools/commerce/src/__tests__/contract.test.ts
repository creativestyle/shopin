import { after, it } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { ConfigService } from '@nestjs/config'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { commerceCatalogContract } from '@core/integration-kit/testing'
import { ServerClientService } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { NavigationService } from '../services/navigation.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import { StoreConfigService } from '../services/store-config.service'
import {
  FAKE_ENV,
  fakeCommercetoolsFetch,
  TIERED_SLUG,
} from './support/fake-commercetools'
import { recordBackend, replayBackend } from './support/recording'

/**
 * The catalog part of the commerce contract against commercetools. CONTRACT_MODE picks the backend: unset, a fake
 * API; `record`, the real project in .env, written to RECORDING (never committed); `replay`, that recording.
 */
const RECORDING = join(__dirname, '../../.recordings/contract.json')
const mode = process.env.CONTRACT_MODE

function backend(): Record<string, string | undefined> {
  if (mode === 'record') {
    const { fetch, save } = recordBackend(
      RECORDING,
      process.env,
      globalThis.fetch
    )
    globalThis.fetch = fetch
    process.once('exit', save)
    return process.env
  }
  if (mode === 'replay') {
    const { fetch, env, unused, missed } = replayBackend(RECORDING, FAKE_ENV)
    globalThis.fetch = fetch
    // a call the integration no longer makes is a change the recording should show
    after(() => {
      assert.deepEqual(missed, [], 'calls not in the recording: record again')
      assert.deepEqual(
        unused.map((e) => `${e.method} ${e.url}`),
        [],
        'recorded calls the contract no longer makes'
      )
    })
    return env
  }
  globalThis.fetch = fakeCommercetoolsFetch
  return FAKE_ENV
}

// The client takes the global fetch when it is built: chosen before any client exists
const env = backend()
const config = {
  get: (key: string) => env[key],
  getOrThrow: (key: string) => {
    const value = env[key]
    if (!value) {
      throw new Error(`${key} is not set`)
    }
    return value
  },
} as ConfigService
const language: LanguageProvider = { getCurrentLanguage: () => 'en-US' }

it(`holds the commerce catalog contract (${mode ?? 'fake client'})`, async () => {
  const server = new ServerClientService(config)
  const client = server.getClient()
  const attributes = new FilterableAttributesCacheService(client)
  const stores = new CommercetoolsStores({}, config, server)
  const catalog = {
    storeConfigService: new StoreConfigService(server, stores, language),
    navigationService: new NavigationService(client, language),
    productCollectionService: new ProductCollectionService(
      client,
      language,
      attributes,
      stores
    ),
    productService: new ProductService(
      client,
      language,
      stores,
      new TailoredSlugs(server)
    ),
    productSearchService: new ProductSearchService(
      client,
      language,
      attributes,
      stores
    ),
  }
  // A real project's products are its own: which has tiers is not known
  const problems = await commerceCatalogContract(
    catalog,
    mode ? {} : { tieredPriceSlug: TIERED_SLUG }
  )
  assert.deepEqual(problems, [])
})

import { after, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfigService } from '@nestjs/config'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { commerceCatalogContract } from '@core/integration-kit/testing'
import { ServerClientService } from '@integrations/commercetools-core'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { NavigationService } from '../services/navigation.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import { StoreConfigService } from '../services/store-config.service'
import { fakeCommercetoolsFetch } from './support/fake-commercetools'
import {
  recordingFetch,
  replayFetch,
  writeRecording,
  type Exchange,
  type Recording,
} from './support/recording'

/**
 * The catalog part of the commerce contract against commercetools. CONTRACT_MODE picks the backend: unset, a fake
 * API; `record`, the real project in .env, written to RECORDING (never committed); `replay`, that recording.
 */
const RECORDING = join(__dirname, '../../.recordings/contract.json')
const mode = process.env.CONTRACT_MODE

const FAKE_ENV: Record<string, string> = {
  COMMERCETOOLS_PROJECT_KEY: 'fake-project',
  COMMERCETOOLS_CLIENT_ID: 'fake-client',
  COMMERCETOOLS_CLIENT_SECRET: 'fake-secret',
  COMMERCETOOLS_API_URL: 'https://api.fake.commercetools.test',
  COMMERCETOOLS_AUTH_URL: 'https://auth.fake.commercetools.test',
}

function backend(): Record<string, string | undefined> {
  if (mode === 'record') {
    const exchanges: Exchange[] = []
    globalThis.fetch = recordingFetch(globalThis.fetch, exchanges)
    const secrets = [
      process.env.COMMERCETOOLS_CLIENT_ID ?? '',
      process.env.COMMERCETOOLS_CLIENT_SECRET ?? '',
    ]
    // only a run that passed whole replaces the last recording: a failed case, hook or cancelled suite exits non-zero
    process.once('exit', (code) =>
      writeRecording(RECORDING, { exchanges }, secrets, code)
    )
    return process.env
  }
  if (mode === 'replay') {
    if (!existsSync(RECORDING)) {
      throw new Error(
        `No recording at ${RECORDING}: run npm run record:contract first`
      )
    }
    const recording = JSON.parse(readFileSync(RECORDING, 'utf8')) as Recording
    const unused = [...recording.exchanges]
    globalThis.fetch = replayFetch(unused)
    // a call the integration no longer makes is a change the recording should show
    after(() =>
      assert.deepEqual(
        unused.map((e) => `${e.method} ${e.url}`),
        [],
        'recorded calls the contract no longer makes'
      )
    )
    return FAKE_ENV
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
  const problems = await commerceCatalogContract({
    storeConfigService: new StoreConfigService(server, config, language),
    navigationService: new NavigationService(client, language),
    productCollectionService: new ProductCollectionService(
      client,
      language,
      attributes
    ),
    productService: new ProductService(client, language),
    productSearchService: new ProductSearchService(
      client,
      language,
      attributes
    ),
  })
  assert.deepEqual(problems, [])
})

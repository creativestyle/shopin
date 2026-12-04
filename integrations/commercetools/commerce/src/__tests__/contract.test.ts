import { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfigService } from '@nestjs/config'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { commercePortContract } from '@core/contracts/testing/commerce-port.contract'
import { ServerClientService } from '@integrations/commercetools-core'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { NavigationService } from '../services/navigation.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductService } from '../services/product.service'
import { discoverFixture } from './support/contract-fixture'
import {
  FAKE_CATALOG,
  fakeCommercetoolsFetch,
} from './support/fake-commercetools'
import {
  recordingFetch,
  replayFetch,
  writeRecording,
  type Exchange,
  type Recording,
} from './support/recording'

/**
 * The commerce port contract against commercetools. CONTRACT_MODE picks the backend: unset, a fake API; `record`, the
 * real project in .env, written to RECORDING (never committed); `replay`, that recording.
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

function backend(): {
  env: Record<string, string | undefined>
  fixture: Recording['fixture']
  /** record mode: fills `fixture` from the project before the first case */
  discover?: () => Promise<void>
} {
  if (mode === 'record') {
    // filled by `discover` before the first case; the contract reads it inside its cases
    const fixture = { productSlug: '', collectionSlug: '' }
    const exchanges: Exchange[] = []
    globalThis.fetch = recordingFetch(globalThis.fetch, exchanges)
    const secrets = [
      process.env.COMMERCETOOLS_CLIENT_ID ?? '',
      process.env.COMMERCETOOLS_CLIENT_SECRET ?? '',
    ]
    // only a run that passed whole replaces the last recording: a failed case, hook or cancelled suite exits non-zero
    process.once('exit', (code) =>
      writeRecording(RECORDING, { fixture, exchanges }, secrets, code)
    )
    // node:test starts a root hook once it is registered: this one needs the services, so it waits for them
    const discover = async () => {
      const { navigationService, productCollectionService } = services()
      Object.assign(
        fixture,
        await discoverFixture(
          await navigationService.getNavigation(),
          async (slug) =>
            (await productCollectionService.getProductCollection(slug, 1, 1))
              .productList[0]?.slug
        )
      )
      // replay reads the slugs from `fixture` and never discovers them: its calls are not the contract's
      exchanges.length = 0
    }
    return { env: process.env, fixture, discover }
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
    return { env: FAKE_ENV, fixture: recording.fixture }
  }
  globalThis.fetch = fakeCommercetoolsFetch
  return { env: FAKE_ENV, fixture: FAKE_CATALOG }
}

// The client takes the global fetch when it is built: chosen before any client exists
const { env, fixture, discover } = backend()
const config = {
  getOrThrow: (key: string) => {
    const value = env[key]
    if (!value) {
      throw new Error(`${key} is not set`)
    }
    return value
  },
} as ConfigService
const language: LanguageProvider = { getCurrentLanguage: () => 'en-US' }

function services() {
  const client = new ServerClientService(config).getClient()
  return {
    productService: new ProductService(client, language),
    productCollectionService: new ProductCollectionService(
      client,
      language,
      new FilterableAttributesCacheService(client)
    ),
    navigationService: new NavigationService(client, language),
  }
}

commercePortContract(
  `commercetools (${mode ?? 'fake client'})`,
  services,
  fixture
)
if (discover) {
  before(discover)
}

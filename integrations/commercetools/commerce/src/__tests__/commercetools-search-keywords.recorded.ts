import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { ConfigService } from '@nestjs/config'
import type { ProductProjection } from '@commercetools/platform-sdk'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { I18N_CONFIG } from '@config/constants'
import {
  ServerClientService,
  type Client,
} from '@integrations/commercetools-core'
import { ProductSearchService } from '../services/product-search.service'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { CommercetoolsStores } from '../config/stores'
import { offeredVariants } from '../helpers/assortment'
import { FAKE_ENV } from './support/fake-commercetools'
import { recordBackend, replayBackend } from './support/recording'

/**
 * Product Search by search keyword against your commercetools project. SEARCH_KEYWORDS_MODE=record reads the
 * project in .env and writes RECORDING (never committed); otherwise the test replays that recording.
 */
const RECORDING = join(__dirname, '../../.recordings/search-keywords.json')
const mode = process.env.SEARCH_KEYWORDS_MODE
const NO_MATCH = 'qxzvshopinnomatch'
const LIMIT = 100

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
  const { fetch, env, unused, missed } = replayBackend(RECORDING, FAKE_ENV)
  globalThis.fetch = fetch
  // a call the search no longer makes is a change the recording should show
  after(() => {
    assert.deepEqual(missed, [], 'calls not in the recording: record again')
    assert.deepEqual(
      unused.map((e) => `${e.method} ${e.url}`),
      [],
      'recorded calls the test no longer makes'
    )
  })
  return env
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

interface Subject {
  productId: string
  keyword: string
  language: string
  otherLanguage: string
}

/** Whether the query matches `text`: it starts the text or one of its words. */
const matches = (text: string | undefined, term: string) =>
  !!text &&
  (text.toLowerCase().startsWith(term) ||
    text.toLowerCase().includes(` ${term}`))

/** A product every language's store offers, with a search keyword in one language that neither its names nor its keywords in the others match. */
async function pickSubject(
  products: readonly ProductProjection[],
  languages: readonly string[],
  offered: (productId: string) => Promise<boolean>
): Promise<Subject | undefined> {
  for (const product of products) {
    for (const language of languages) {
      for (const { text } of product.searchKeywords?.[language] ?? []) {
        const keyword = text.toLowerCase()
        const others = languages.filter((other) => other !== language)
        const clear =
          !matches(product.name[language], keyword) &&
          others.every(
            (other) =>
              !matches(product.name[other], keyword) &&
              !(product.searchKeywords?.[other] ?? []).some((k) =>
                matches(k.text, keyword)
              )
          )
        if (clear && others[0] && (await offered(product.id))) {
          return {
            productId: product.id,
            keyword,
            language,
            otherLanguage: others[0],
          }
        }
      }
    }
  }
  return undefined
}

async function publishedProducts(client: Client): Promise<ProductProjection[]> {
  const products: ProductProjection[] = []
  for (let total = Infinity; products.length < total; ) {
    const { body } = await client
      .productProjections()
      .get({
        queryArgs: { staged: false, limit: 500, offset: products.length },
      })
      .execute()
    total = body.total ?? body.results.length
    if (!body.results.length) {
      break
    }
    products.push(...body.results)
  }
  return products
}

describe('commercetools product search by search keyword', () => {
  const server = new ServerClientService(config)
  const client = server.getClient()
  const stores = new CommercetoolsStores({}, config, server)
  let subject: Subject

  const searchService = (language: string) =>
    new ProductSearchService(
      client,
      { getCurrentLanguage: () => language } as never,
      new FilterableAttributesCacheService(client),
      stores
    )

  /** Every product the search found; throws when they do not all fit on one page. */
  const allIds = (response: ProductSearchResponse, query: string) => {
    if (response.total > LIMIT) {
      throw new Error(
        `"${query}" found ${response.total} products, more than one page of ${LIMIT}: record with a rarer keyword`
      )
    }
    return response.products.map((product) => product.id)
  }

  before(async () => {
    const languages = I18N_CONFIG.supportedLocales
    const assortments = await Promise.all(
      languages.map((language) => stores.assortment(language))
    )
    const offered = async (productId: string) =>
      (
        await Promise.all(
          assortments.map((assortment) =>
            offeredVariants(client, assortment, productId)
          )
        )
      ).every((variants) => variants !== null)
    const found = await pickSubject(
      await publishedProducts(client),
      languages,
      offered
    )
    if (!found) {
      throw new Error(
        `The project needs a published product that every language's store offers, with a search keyword in one of ${I18N_CONFIG.supportedLocales.join(', ')} that its names and its keywords in the other languages do not match (Merchant Center: the product's search keywords)`
      )
    }
    subject = found
  })

  it('finds the product by its keyword in its language, as you type', async () => {
    const service = searchService(subject.language)
    for (const query of [subject.keyword, subject.keyword.slice(0, 3)]) {
      const response = await service.searchProducts({ query, limit: LIMIT })
      assert.ok(allIds(response, query).includes(subject.productId), query)
    }
  })

  it('finds it on the results page too', async () => {
    const response = await searchService(subject.language).searchProducts({
      query: subject.keyword,
      faceted: true,
      limit: LIMIT,
    })
    assert.ok(allIds(response, subject.keyword).includes(subject.productId))
  })

  it('does not find it by its keyword in another language', async () => {
    const response = await searchService(subject.otherLanguage).searchProducts({
      query: subject.keyword,
      limit: LIMIT,
    })
    assert.ok(!allIds(response, subject.keyword).includes(subject.productId))
  })

  it('finds nothing for a word neither a keyword nor in a name', async () => {
    const response = await searchService(subject.language).searchProducts({
      query: NO_MATCH,
    })
    assert.equal(response.total, 0)
  })
})

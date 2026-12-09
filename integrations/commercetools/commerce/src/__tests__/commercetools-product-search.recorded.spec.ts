// Product Search by search keyword against answers recorded from a real project (never committed); skipped without them.
import fs from 'node:fs'
import path from 'node:path'
import { ConfigService } from '@nestjs/config'
import type { ProductProjection } from '@commercetools/platform-sdk'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { I18N_CONFIG } from '@config/constants'
import {
  ServerClientService,
  type Client,
} from '@integrations/commercetools-core'
import { ProductSearchService } from '../services/product-search.service'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { recordFetch, replayFetch, type Recording } from './recorded-fetch'
import { fakeStores } from './fake-stores'

interface Subject {
  productId: string
  keyword: string
  language: string
  otherLanguage: string
}

const FILE = path.join(__dirname, '__recordings__', 'product-search.json')
const RECORDING = process.env.COMMERCETOOLS_RECORD === '1'
const NO_MATCH = 'qxzvshopinnomatch'
const LIMIT = 100
const REPLAY_ENV = {
  COMMERCETOOLS_CLIENT_ID: 'recorded',
  COMMERCETOOLS_CLIENT_SECRET: 'recorded',
  COMMERCETOOLS_PROJECT_KEY: 'recorded',
  COMMERCETOOLS_API_URL: 'https://api.recorded.invalid',
  COMMERCETOOLS_AUTH_URL: 'https://auth.recorded.invalid',
}

const recorded: Recording<Subject> | undefined =
  !RECORDING && fs.existsSync(FILE)
    ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
    : undefined

const apiBase = (env: Record<string, string | undefined>) =>
  `${env.COMMERCETOOLS_API_URL}/${env.COMMERCETOOLS_PROJECT_KEY}`

/** Whether the query matches `text`: it starts the text or one of its words. */
const matches = (text: string | undefined, term: string) =>
  !!text &&
  (text.toLowerCase().startsWith(term) ||
    text.toLowerCase().includes(` ${term}`))

/** A product's search keyword in one language that neither its names nor its keywords in the others match. */
function pickSubject(
  products: readonly ProductProjection[],
  languages: readonly string[]
): Subject | undefined {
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
        if (clear && others[0]) {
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

const searchService = (client: Client, language: string) =>
  new ProductSearchService(
    client,
    { getCurrentLanguage: () => language } as never,
    new FilterableAttributesCacheService(client),
    fakeStores()
  )

const describeRecorded = RECORDING || recorded ? describe : describe.skip

describeRecorded('commercetools product search by search keyword', () => {
  let client: Client
  let subject: Subject
  let done: () => void

  beforeAll(async () => {
    if (!RECORDING) {
      subject = recorded!.subject
      done = replayFetch(apiBase(REPLAY_ENV), recorded!.answers)
      client = new ServerClientService(
        new ConfigService(REPLAY_ENV)
      ).getClient()
      return
    }
    const config = new ConfigService(process.env)
    const found = pickSubject(
      await publishedProducts(new ServerClientService(config).getClient()),
      I18N_CONFIG.supportedLocales
    )
    if (!found) {
      throw new Error(
        `The project needs a published product with a search keyword in one of ${I18N_CONFIG.supportedLocales.join(', ')} that its names and its keywords in the other languages do not match (Merchant Center: the product's search keywords)`
      )
    }
    subject = found
    const recorder = recordFetch(apiBase(process.env))
    client = new ServerClientService(config).getClient()
    done = () => {
      recorder.restore()
      fs.mkdirSync(path.dirname(FILE), { recursive: true })
      fs.writeFileSync(
        FILE,
        JSON.stringify({ subject, answers: recorder.answers }, null, 2)
      )
    }
  })
  afterAll(() => done?.())

  /** Every product the search found; throws when they do not all fit on one page. */
  const allIds = (response: ProductSearchResponse, query: string) => {
    if (response.total > LIMIT) {
      throw new Error(
        `"${query}" found ${response.total} products, more than one page of ${LIMIT}: record with a rarer keyword`
      )
    }
    return response.products.map((product) => product.id)
  }

  it('finds the product by its keyword in its language, as you type', async () => {
    const service = searchService(client, subject.language)
    for (const query of [subject.keyword, subject.keyword.slice(0, 3)]) {
      const response = await service.searchProducts({ query, limit: LIMIT })
      expect(allIds(response, query)).toContain(subject.productId)
    }
  })

  it('finds it on the results page too', async () => {
    const response = await searchService(
      client,
      subject.language
    ).searchProducts({ query: subject.keyword, faceted: true, limit: LIMIT })
    expect(allIds(response, subject.keyword)).toContain(subject.productId)
  })

  it('does not find it by its keyword in another language', async () => {
    const response = await searchService(
      client,
      subject.otherLanguage
    ).searchProducts({ query: subject.keyword, limit: LIMIT })
    expect(allIds(response, subject.keyword)).not.toContain(subject.productId)
  })

  it('finds nothing for a word neither a keyword nor in a name', async () => {
    const response = await searchService(
      client,
      subject.language
    ).searchProducts({ query: NO_MATCH })
    expect(response.total).toBe(0)
  })
})

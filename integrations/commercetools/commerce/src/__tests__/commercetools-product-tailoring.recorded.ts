import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { NotFoundException } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import type { ProductTailoring } from '@commercetools/platform-sdk'
import type { ProductResponse } from '@core/contracts/product/product'
import { galleryImages } from '@core/contracts/product/product-gallery'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { I18N_CONFIG, type SupportedLocale } from '@config/constants'
import { getLocalizedString } from '@core/i18n'
import { ServerClientService } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import { FilterableAttributesCacheService } from '../services/filterable-attributes-cache.service'
import { descriptionToRichText } from '../helpers/description-to-rich-text'
import { fetchPublishedTailorings } from '../helpers/fetch-tailorings'
import {
  ProductProjectionPagedQueryApiResponseSchema,
  type ProductProjectionApiResponse,
} from '../schemas/product-projection'
import { FAKE_ENV } from './support/fake-commercetools'
import { recordBackend, replayBackend } from './support/recording'

// Tailoring against the project in .env (TAILORING_MODE=record, read only), else its recording
const RECORDING = join(__dirname, '../../.recordings/product-tailoring.json')
const mode = process.env.TAILORING_MODE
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
  // a call the test no longer makes is a change the recording should show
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
/** Tailoring reads refused or not replayable: the services log them and go on without tailoring */
const refused: string[] = []
const backendFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const { url } = new Request(input, init)
  const isTailoring = url.includes('/product-tailoring')
  try {
    const response = await backendFetch(input, init)
    if (isTailoring && !response.ok) {
      refused.push(`${response.status} ${url}`)
    }
    return response
  } catch (error) {
    if (isTailoring) {
      refused.push(`${String(error)} ${url}`)
    }
    throw error
  }
}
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

/** A product of the live catalog in the store of `language`, with its tailoring there if it has one */
interface Subject {
  language: SupportedLocale
  product: ProductProjectionApiResponse
  tailoring?: ProductTailoring
}

describe('commercetools product tailoring', () => {
  const server = new ServerClientService(config)
  const client = server.getClient()
  const stores = new CommercetoolsStores({}, config, server)
  const tailoredSlugs = new TailoredSlugs(server)
  const attributes = new FilterableAttributesCacheService(client)
  const languageOf = (language: SupportedLocale) => ({
    getCurrentLanguage: () => language,
  })
  const productPage = (language: SupportedLocale, slug: string) =>
    new ProductService(
      client,
      languageOf(language),
      stores,
      tailoredSlugs
    ).getProduct(slug)

  const unpublished: {
    language: SupportedLocale
    tailoring: ProductTailoring
  }[] = []
  const untailored: Subject[] = []
  let published: Subject | undefined

  /** Every tailoring in the store, published or not */
  async function tailorings(storeKey: string) {
    const all: ProductTailoring[] = []
    for (let lastId: string | undefined, more = true; more; ) {
      const { body } = await client
        .inStoreKeyWithStoreKeyValue({ storeKey })
        .productTailoring()
        .get({
          queryArgs: {
            ...(lastId && { where: `id > "${lastId}"` }),
            sort: 'id asc',
            limit: 500,
            withTotal: false,
          },
        })
        .execute()
      all.push(...body.results)
      lastId = body.results.at(-1)?.id
      more = body.results.length === 500
    }
    return all
  }

  async function liveProducts(where?: string) {
    const { body } = await client
      .productProjections()
      .get({
        queryArgs: {
          ...(where && { where }),
          staged: false,
          sort: 'id asc',
          limit: 20,
        },
      })
      .execute()
    return ProductProjectionPagedQueryApiResponseSchema.parse(body).results
  }

  /** The product's card when the shopper searches its original name */
  async function searchCard({
    product,
    language,
  }: Subject): Promise<ProductCardResponse> {
    const name = getLocalizedString(product.name, language)
    assert.ok(name, `product ${product.id} has no name`)
    const { products } = await new ProductSearchService(
      client,
      languageOf(language),
      attributes,
      stores
    ).searchProducts({ query: name, limit: LIMIT })
    const found = products.find((p) => p.id === product.id)
    assert.ok(
      found,
      `searching "${name}" in ${language} did not list product ${product.id} among ${LIMIT} products`
    )
    return found
  }

  before(async () => {
    const catalog = await liveProducts()
    for (const language of I18N_CONFIG.supportedLocales) {
      const all = await tailorings(stores.storeKey(language))
      for (const tailoring of all.filter((t) => t.published !== true)) {
        unpublished.push({ language, tailoring })
      }
      const tailored = new Set(
        all.filter((t) => t.published === true).map((t) => t.product.id)
      )
      const product = catalog.find(
        (p) => !tailored.has(p.id) && p.slug[language]
      )
      if (product) {
        untailored.push({ language, product })
      }
      const publishedOne = all.find((t) => t.published === true)
      if (!published && publishedOne) {
        const [live] = await liveProducts(`id="${publishedOne.product.id}"`)
        if (live) {
          published = { language, product: live, tailoring: publishedOne }
        }
      }
    }
  })

  /** The original data of the product in its language */
  const original = ({ product, language }: Subject) => ({
    name: getLocalizedString(product.name, language),
    slug: getLocalizedString(product.slug, language),
    description: descriptionToRichText(
      getLocalizedString(product.description, language)
    ),
    images: (product.masterVariant.images ?? []).map((i) => i.url),
  })
  const shown = ({ product }: ProductResponse) => ({
    name: product.name,
    slug: product.slug,
    description: product.description,
    images: galleryImages(product.gallery.media).map((i) => i.src),
  })

  it('never returns an unpublished tailoring', async (t) => {
    if (!unpublished.length) {
      t.skip('the project has no unpublished tailoring')
      return
    }
    for (const { language, tailoring } of unpublished) {
      const storeKey = stores.storeKey(language)
      const { id } = tailoring.product
      const found = await fetchPublishedTailorings(client, storeKey, [id])
      assert.ok(found, `tailoring read for ${tailoring.key}`)
      assert.equal(found.has(id), false, `tailoring ${tailoring.key}`)

      for (const data of [tailoring.current, tailoring.staged]) {
        const slug = data.slug?.[language]
        if (slug) {
          await assert.rejects(productPage(language, slug), NotFoundException)
        }
      }
      const [live] = await liveProducts(`id="${id}"`)
      if (!live) {
        t.diagnostic(
          `product ${id} of tailoring ${tailoring.key} is not published: its page and cards are not checked`
        )
        continue
      }
      const subject = { language, product: live }
      const expected = original(subject)
      assert.ok(expected.slug, `product ${id} has no slug in ${language}`)
      assert.deepEqual(
        shown(await productPage(language, expected.slug)),
        expected
      )
      const card = await searchCard(subject)
      assert.deepEqual(
        { name: card.name, slug: card.slug },
        { name: expected.name, slug: expected.slug }
      )
    }
  })

  it('shows the original data where the store has no published tailoring', async () => {
    assert.ok(untailored.length, 'the project lists no product')
    for (const subject of untailored) {
      const expected = original(subject)
      const page = await productPage(subject.language, expected.slug!)
      assert.deepEqual(shown(page), expected, subject.language)

      const card = await searchCard(subject)
      assert.deepEqual(
        { name: card.name, slug: card.slug, image: card.image.src },
        {
          name: expected.name,
          slug: expected.slug,
          image: expected.images[0] ?? card.image.src,
        },
        subject.language
      )
      // a slug no product has: looked up in the store's tailored slugs too
      await assert.rejects(
        productPage(subject.language, 'shopin-no-such-product'),
        NotFoundException
      )
    }
  })

  it('shows a published tailoring on the product page and the cards', async (t) => {
    if (!published?.tailoring) {
      t.skip(
        'the project has no published tailoring of a published product: publish one in the Merchant Center to check it'
      )
      return
    }
    const { language, product, tailoring } = published
    const data = tailoring.current
    const before = original(published)
    const tailored = (value: Record<string, string> | undefined) =>
      value?.[language]?.trim() || undefined
    const { id, sku } = product.masterVariant
    const images = data.variants
      ?.find((v: { id?: number; sku?: string }) =>
        v.id !== undefined ? v.id === id : v.sku !== undefined && v.sku === sku
      )
      ?.images?.map((i) => i.url)
    const expected = {
      name: tailored(data.name) ?? before.name,
      slug: tailored(data.slug) ?? before.slug,
      description: tailored(data.description)
        ? descriptionToRichText(tailored(data.description))
        : before.description,
      images: images?.length ? images : before.images,
    }
    assert.ok(before.slug, `product ${product.id} has no slug in ${language}`)

    const page = await productPage(language, before.slug)
    assert.deepEqual(shown(page), expected)
    const metaTitle = tailored(data.metaTitle)
    const metaDescription = tailored(data.metaDescription)
    if (metaTitle) {
      assert.equal(page.seo?.metaTitle, metaTitle)
    }
    if (metaDescription) {
      assert.equal(page.seo?.metaDescription, metaDescription)
    }
    if (expected.slug && expected.slug !== before.slug) {
      assert.deepEqual(
        shown(await productPage(language, expected.slug)),
        expected,
        'the tailored slug opens the same page'
      )
    }

    const card = await searchCard(published)
    assert.deepEqual(
      { name: card.name, slug: card.slug, image: card.image.src },
      {
        name: expected.name,
        slug: expected.slug,
        image: expected.images[0] ?? card.image.src,
      }
    )
  })

  it('makes only tailoring reads the API accepts', () => {
    assert.deepEqual(refused, [])
  })
})

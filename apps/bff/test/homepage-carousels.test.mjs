// The mock CMS's homepage lists products from the mock commerce: a category it does not hold leaves its carousel empty
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

/** The slug the storefront asks each language's homepage by */
const HOMEPAGES = { 'en-US': 'homepage', 'de-DE': 'startseite' }

const { cases: CASES, server } = await nestApp(['commerce', 'cms'])
const { I18N_CONFIG } = await import('@config/constants')

test(
  'every product carousel on the homepage lists products',
  CASES,
  async () => {
    const languages = [...I18N_CONFIG.supportedLocales]
    assert.deepEqual(Object.keys(HOMEPAGES).sort(), languages.sort())

    const carousels = []
    for (const [language, slug] of Object.entries(HOMEPAGES)) {
      const { body } = await request(server())
        .get(`/bff/content/page/${slug}`)
        .set('Accept-Language', language)
        .expect(200)
      carousels.push(
        ...body.components.filter(({ type }) => type === 'productCarousel')
      )
    }
    // The German homepage has none
    assert.ok(carousels.length > 0, 'a homepage has a product carousel')
    const empty = carousels.filter(({ products }) => !products?.length)
    assert.deepEqual(
      empty.map(({ categorySlug }) => categorySlug),
      [],
      'categories without products'
    )
  }
)

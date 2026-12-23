// The product route's gallery on the mock: the commerce's images and 360° view, then the media the mock CMS links to
// the product, in its order, without the file of an unknown type it links too (integrations/mock/cms)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const PRODUCT = 'e2e-product-with-media'

const { cases: CASES, server } = await nestApp(['commerce', 'cms'])

for (const language of ['en-US', 'de-DE']) {
  test(
    `the product route returns one ordered gallery in ${language}`,
    CASES,
    async () => {
      const { body } = await request(server())
        .get(`/bff/product/slug/${PRODUCT}/page`)
        .set('Accept-Language', language)
        .expect(200)
      const { media } = body.product.gallery

      assert.deepEqual(
        media.map(({ type }) => type),
        ['image', 'spin', 'image', 'video', 'image']
      )
      const [image, spin, , video, linkedImage] = media
      assert.deepEqual(image, {
        type: 'image',
        src: '/images/product-image.png',
        alt: 'Recycled Metal Table',
      })
      assert.equal(spin.frames.length, 24)
      assert.equal(spin.alt, 'Recycled Metal Table')
      assert.deepEqual(video, {
        type: 'video',
        src: '/videos/product-media.webm',
        alt: 'Recycled Metal Table turning on the spot',
        poster: '/images/product-media/video-poster.svg',
      })
      assert.equal(linkedImage.alt, 'Recycled Metal Table in a dining room')
      assert.ok(
        media.every(({ src }) => !src?.endsWith('.pdf')),
        'the linked PDF is left out'
      )
    }
  )
}

test(
  'a product the CMS links nothing to keeps its own images',
  CASES,
  async () => {
    const { body } = await request(server())
      .get('/bff/product/slug/e2e-regular-product/page')
      .expect(200)

    assert.ok(body.product.gallery.media.length > 0)
    assert.ok(body.product.gallery.media.every(({ type }) => type === 'image'))
  }
)

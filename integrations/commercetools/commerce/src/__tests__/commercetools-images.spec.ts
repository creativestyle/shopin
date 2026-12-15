import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { matchesImageHost } from '@core/integration-kit'
import { images } from '../images'

const CT_HOST = 'https://images.eu-central-1.aws.commercetools.com/project'

const [cdn] = images

function load(src: string, width: number): string {
  if (!cdn?.loader) {
    throw new Error('the CDN source has no loader')
  }
  return cdn.loader({ src, width })
}

describe('commercetools images', () => {
  it('declares only the commercetools image CDN, with its loader', () => {
    assert.equal(images.length, 1)
    assert.equal(typeof cdn?.loader, 'function')
  })

  // Every region and cloud the API documents, in both host forms seen on real projects
  for (const host of [
    'images.eu-central-1.aws.commercetools.com',
    'images.us-east-2.aws.commercetools.com',
    'images.cdn.europe-west1.gcp.commercetools.com',
    'images.cdn.us-central1.gcp.commercetools.com',
    'images.cdn.australia-southeast1.gcp.commercetools.com',
  ]) {
    it(`sizes the images of ${host}`, () => {
      assert.ok(matchesImageHost(cdn?.hosts ?? [], host))
      assert.equal(
        load(`https://${host}/project/image.jpg`, 400),
        `https://${host}/project/image-medium.jpg`
      )
    })
  }

  it('does not size the images of a look-alike host', () => {
    assert.ok(
      !matchesImageHost(cdn?.hosts ?? [], 'commercetools.com.evil.example')
    )
    assert.ok(!matchesImageHost(cdn?.hosts ?? [], 'evilcommercetools.com'))
  })

  describe('size suffix breakpoints', () => {
    const src = `${CT_HOST}/image.jpg`

    it('selects -thumb at width ≤ 50', () => {
      assert.match(load(src, 50), /-thumb/)
      assert.match(load(src, 1), /-thumb/)
    })

    it('selects -small at width ≤ 150', () => {
      assert.match(load(src, 150), /-small/)
      assert.match(load(src, 51), /-small/)
    })

    it('selects -medium at width ≤ 400', () => {
      assert.match(load(src, 400), /-medium/)
      assert.match(load(src, 151), /-medium/)
    })

    it('selects -large at width ≤ 700', () => {
      assert.match(load(src, 700), /-large/)
      assert.match(load(src, 401), /-large/)
    })

    it('selects -zoom at width > 700', () => {
      assert.match(load(src, 701), /-zoom/)
      assert.match(load(src, 1400), /-zoom/)
    })
  })

  describe('URL transformation', () => {
    const width = 700 // -large

    it('inserts suffix before the extension', () => {
      assert.equal(
        load(`${CT_HOST}/image.jpg`, width),
        `${CT_HOST}/image-large.jpg`
      )
    })

    it('preserves query string after the suffix', () => {
      assert.equal(
        load(`${CT_HOST}/image.jpg?v=1`, width),
        `${CT_HOST}/image-large.jpg?v=1`
      )
    })

    it('preserves a bare fragment (no query string)', () => {
      assert.equal(
        load(`${CT_HOST}/image.jpg#anchor`, width),
        `${CT_HOST}/image-large.jpg#anchor`
      )
    })

    it('preserves both query string and fragment', () => {
      assert.equal(
        load(`${CT_HOST}/image.jpg?v=1#anchor`, width),
        `${CT_HOST}/image-large.jpg?v=1#anchor`
      )
    })

    it('is a no-op for extensionless URLs', () => {
      const src = `${CT_HOST}/image`
      assert.equal(load(src, width), src)
    })

    it('handles .png extension', () => {
      assert.equal(
        load(`${CT_HOST}/image.png`, width),
        `${CT_HOST}/image-large.png`
      )
    })
  })
})

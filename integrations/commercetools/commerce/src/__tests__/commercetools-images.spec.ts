import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { images } from '../images'

const CT_HOST = 'https://images.eu-central-1.aws.commercetools.com/project'

const [cdn, sampleData] = images

function load(src: string, width: number): string {
  if (!cdn?.loader) {
    throw new Error('the CDN source has no loader')
  }
  return cdn.loader({ src, width })
}

describe('commercetools images', () => {
  it('serves the commercetools image CDN with its loader', () => {
    assert.deepEqual(cdn?.hosts, ['images.eu-central-1.aws.commercetools.com'])
  })

  it("leaves the sample data's buckets to Next's optimizer", () => {
    assert.equal(images.length, 2)
    assert.deepEqual(sampleData, {
      hosts: ['storage.googleapis.com'],
      pathname: '/merchant-center-europe/sample-data/**',
    })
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

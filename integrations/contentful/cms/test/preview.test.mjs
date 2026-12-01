/**
 * The Contentful CMS's preview request (the storefront's PreviewRequest slot): the usual preview URL
 * (`/api/draft?secret=…&slug=…&locale=…`). It only reads the parameters; the storefront compares the secret.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewRequest } from '../dist/preview.js'

test('reads the secret, the slug and the locale from the query', () => {
  assert.deepEqual(
    previewRequest(
      new URLSearchParams('secret=s3cret&slug=about&locale=de-DE')
    ),
    { secret: 's3cret', slug: 'about', locale: 'de-DE' }
  )
})

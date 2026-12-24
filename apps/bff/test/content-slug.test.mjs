// The content slug reaches the CMS decoded once, as Express hands it over
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const { cases: CASES, server } = await nestApp(['commerce', 'cms'])

test(
  'a slug with an encoded % reaches the CMS as it was sent, not as a server error',
  CASES,
  async () => {
    // The mock CMS answers every slug with a page of that slug
    const { status, body } = await request(server()).get(
      '/bff/content/page/100%25'
    )
    assert.equal(status, 200)
    assert.equal(body.slug, '100%')
  }
)

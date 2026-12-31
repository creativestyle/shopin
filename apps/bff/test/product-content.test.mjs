// The product page's description, attribute groups and extra sections through the BFF on the mock, in both languages
import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { nestApp } from './support/nest-app.mjs'

const { cases: CASES, server } = await nestApp(['commerce'])

for (const [language, material, care, step] of [
  ['en-US', '100% cotton', 'Care instructions', 'Hang up to dry'],
  ['de-DE', '100 % Baumwolle', 'Pflegehinweise', 'Hängend trocknen'],
]) {
  test(
    `${language}: a product has rich text, grouped attributes and care instructions`,
    CASES,
    async () => {
      const { body } = await request(server())
        .get('/bff/product/slug/e2e-tailored-product/page')
        .set('Accept-Language', language)
        .expect(200)
      const { description, attributeGroups, contentSections } = body.product

      assert.equal(description.nodeType, 'document')
      assert.equal(description.content[0].nodeType, 'paragraph')
      assert.equal(attributeGroups[0].attributes[0].value, material)
      assert.equal(attributeGroups[0].attributes[1].value, true)
      assert.equal(contentSections[0].title, care)
      assert.match(JSON.stringify(contentSections[0].content), new RegExp(step))
    }
  )
}

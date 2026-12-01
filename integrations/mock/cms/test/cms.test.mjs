/**
 * Mock CMS: its descriptor serves cms only (a part of mock data, id `mock`), and its page and layout services serve
 * valid pages (their own and a default one), header and footer.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ContentPageResponseSchema } from '@core/contracts/content/page'
import {
  FooterResponseSchema,
  HeaderResponseSchema,
} from '@core/contracts/content/layout'
import descriptor from '../dist/shopin.js'
import { PageService, LayoutService } from '../dist/index.js'

test('the descriptor serves cms only, under the id of mock data', () => {
  const part = descriptor.mockCms()
  assert.equal(part.id, 'mock')
  assert.deepEqual(Object.keys(part.ports), ['cms'])
  assert.equal(part.ports.cms().category, 'cms')
})

for (const [slug, title] of [
  ['homepage', 'Hero slider'],
  ['about', 'Our team'],
  ['support', 'FAQ'],
]) {
  test(`serves its own ${slug} page as a valid content page`, async () => {
    const page = await new PageService().getPage(slug)
    ContentPageResponseSchema.parse(page)
    assert.ok(JSON.stringify(page).includes(`"title":"${title}"`))
  })
}

test('serves the legal pages the storefront links to, under their slug', async () => {
  for (const slug of ['imprint', 'terms', 'privacy']) {
    const page = await new PageService().getPage(slug)
    ContentPageResponseSchema.parse(page)
    assert.equal(page.slug, slug)
  }
})

test('a page it does not have is not found (404), never a filler page: /setup on the shop config', async () => {
  for (const slug of ['setup', 'any-other-page']) {
    await assert.rejects(
      new PageService().getPage(slug),
      (e) => e.getStatus() === 404
    )
  }
})

test('serves a valid header and footer', async () => {
  const layout = new LayoutService()
  HeaderResponseSchema.parse(await layout.getHeader())
  FooterResponseSchema.parse(await layout.getFooter())
})

/** Every image (an object with `url` and `alt`) in a value, at any depth. */
function images(value, found = []) {
  if (Array.isArray(value)) {
    value.forEach((v) => images(v, found))
  } else if (value && typeof value === 'object') {
    if (typeof value.url === 'string' && 'alt' in value) {
      found.push(value.url)
    }
    Object.values(value).forEach((v) => images(v, found))
  }
  return found
}

test('every image host the sample pages use is declared, so the storefront resizes and preconnects it (criterion 20)', async () => {
  const sources = [descriptor.mockCms().storefront.contentImages]
    .flat()
    .filter(Boolean)
  const sourceOf = (url) => {
    const host = new URL(url).hostname
    return sources.find((s) =>
      s.hosts.some((h) => host === h || host.endsWith(`.${h}`))
    )
  }
  const pages = await Promise.all(
    ['homepage', 'about', 'support', 'imprint'].map((slug) =>
      new PageService().getPage(slug)
    )
  )
  const layout = new LayoutService()
  const urls = images([
    pages,
    await layout.getHeader(),
    await layout.getFooter(),
  ])
  assert.ok(urls.length > 0)
  // a storefront file needs no host; any remote image must come from a declared host
  assert.deepEqual(
    urls.filter((url) => /^https?:\/\//.test(url) && !sourceOf(url)),
    [],
    'image hosts the descriptor does not declare'
  )
})

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  loadDemoData,
  type DemoDataSteps,
  type SpaceContent,
} from '../lib/load'
import type { Snapshot } from '../lib/snapshot'

const snapshot = {
  locales: [],
  contentTypes: [{ sys: { id: 'page' }, fields: [{ id: 'title' }] }],
  editorInterfaces: [],
  entries: [{ sys: { id: 'home', contentType: { sys: { id: 'page' } } } }],
  assets: [{ sys: { id: 'hero' } }],
  tags: [],
} as Snapshot

const empty: SpaceContent = { contentTypes: [], entries: [], assets: [] }
const page = { id: 'page', fields: ['title'] }
const loaded = (published = true): SpaceContent => ({
  contentTypes: [page],
  entries: [{ id: 'home', contentType: 'page', published }],
  assets: [{ id: 'hero', published: true }],
})

/** Steps over a space that reads `before` until the import, then `after` */
function steps(before: SpaceContent, after = loaded()) {
  const lines: string[] = []
  let imported = 0
  const fake: DemoDataSteps = {
    readSpace: async () => (imported ? after : before),
    importSnapshot: async () => {
      imported++
    },
    log: (line) => lines.push(line),
  }
  return { fake, lines, imported: () => imported }
}

describe('loading the demo state', () => {
  it('imports into an empty space and checks that all of it is published', async () => {
    const { fake, imported, lines } = steps(empty)
    assert.equal(await loadDemoData(snapshot, fake), true)
    assert.equal(imported(), 1)
    assert.match(
      lines.join('\n'),
      /1 content types, 1 entries and 1 assets, all published/
    )
  })

  it('imports again into a space holding only what it created', async () => {
    const { fake, imported } = steps(loaded())
    assert.equal(await loadDemoData(snapshot, fake), true)
    assert.equal(imported(), 1)
  })

  it('refuses a space with foreign content before any write, naming it', async () => {
    const { fake, imported, lines } = steps({
      contentTypes: [page, { id: 'blogPost', fields: ['title'] }],
      entries: [
        { id: 'home', contentType: 'page', published: true },
        { id: 'post1', contentType: 'blogPost', published: true },
      ],
      assets: [],
    })
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.equal(imported(), 0)
    assert.match(lines[0]!, /content type "blogPost", entry post1 \(blogPost\)/)
    assert.match(lines[0]!, /into an empty space/)
  })

  it("refuses a space's own type that has the snapshot's id, naming its fields", async () => {
    const { fake, imported, lines } = steps({
      ...empty,
      contentTypes: [{ id: 'page', fields: ['title', 'author', 'body'] }],
    })
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.equal(imported(), 0)
    assert.match(lines[0]!, /content type "page" \(fields author, body\)/)
  })

  it('imports into a type with fewer fields than the snapshot', async () => {
    const { fake, imported } = steps({
      ...empty,
      contentTypes: [{ id: 'page', fields: [] }],
    })
    assert.equal(await loadDemoData(snapshot, fake), true)
    assert.equal(imported(), 1)
  })

  it('names how many more it found past the first ten', async () => {
    const { fake, lines } = steps({
      ...empty,
      contentTypes: Array.from({ length: 12 }, (_, i) => ({
        id: `type${i}`,
        fields: [],
      })),
    })
    await loadDemoData(snapshot, fake)
    assert.match(lines[0]!, /and 2 more/)
  })

  it('fails when an entry did not publish, naming it', async () => {
    const { fake, lines } = steps(empty, loaded(false))
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.match(lines.at(-1)!, /missing or unpublished: entry home\./)
  })

  it('fails when an asset is missing', async () => {
    const { fake, lines } = steps(empty, { ...loaded(), assets: [] })
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.match(lines.at(-1)!, /asset hero/)
  })
})

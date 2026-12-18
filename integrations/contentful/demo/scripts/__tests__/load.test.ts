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
  contentTypes: [{ sys: { id: 'page' } }],
  editorInterfaces: [],
  entries: [{ sys: { id: 'home', contentType: { sys: { id: 'page' } } } }],
  assets: [{ sys: { id: 'hero' } }],
  tags: [],
} as Snapshot

function steps(space: SpaceContent, assets = 1) {
  const lines: string[] = []
  const imported: Snapshot[] = []
  const fake: DemoDataSteps = {
    readSpace: async () => space,
    importSnapshot: async (given) => {
      imported.push(given)
      return {
        contentTypes: [{}],
        entries: [{}],
        assets: Array.from({ length: assets }, () => ({})),
      }
    },
    log: (line) => lines.push(line),
  }
  return { fake, lines, imported }
}

describe('loading the demo state', () => {
  it('imports into an empty space', async () => {
    const { fake, imported, lines } = steps({ contentTypes: [], entries: [] })
    assert.equal(await loadDemoData(snapshot, fake), true)
    assert.equal(imported.length, 1)
    assert.match(lines.join('\n'), /1 content types, 1 entries and 1 assets/)
  })

  it('imports again into a space holding only what it created', async () => {
    const { fake, imported } = steps({
      contentTypes: ['page'],
      entries: [{ id: 'home', contentType: 'page' }],
    })
    assert.equal(await loadDemoData(snapshot, fake), true)
    assert.equal(imported.length, 1)
  })

  it('refuses a space with foreign content before any write, naming it', async () => {
    const { fake, imported, lines } = steps({
      contentTypes: ['page', 'blogPost'],
      entries: [
        { id: 'home', contentType: 'page' },
        { id: 'post1', contentType: 'blogPost' },
      ],
    })
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.equal(imported.length, 0)
    assert.match(lines[0]!, /content type "blogPost", entry post1 \(blogPost\)/)
    assert.match(lines[0]!, /into an empty space/)
  })

  it('names how many more it found past the first ten', async () => {
    const { fake, lines } = steps({
      contentTypes: Array.from({ length: 12 }, (_, i) => `type${i}`),
      entries: [],
    })
    await loadDemoData(snapshot, fake)
    assert.match(lines[0]!, /and 2 more/)
  })

  it('fails when an asset did not load', async () => {
    const { fake, lines } = steps({ contentTypes: [], entries: [] }, 0)
    assert.equal(await loadDemoData(snapshot, fake), false)
    assert.match(lines.at(-1)!, /1 of 1 assets did not load/)
  })
})

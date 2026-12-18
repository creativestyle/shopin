import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  contentTypeChanges,
  linkedAssetIds,
  snapshotOf,
  type Snapshot,
} from '../lib/snapshot'

const link = (id: string) => ({ sys: { type: 'Link', linkType: 'Asset', id } })

const exported = {
  locales: [
    { sys: { id: 'l2', version: 3 }, code: 'de-DE', fallbackCode: null },
    { sys: { id: 'l1', version: 1 }, code: 'en-US', default: true },
  ],
  contentTypes: [
    { sys: { id: 'page', updatedAt: 'x', publishedVersion: 4 }, fields: [] },
  ],
  entries: [
    {
      sys: {
        id: 'b',
        contentType: { sys: { id: 'page' } },
        revision: 9,
        locale: 'en-US',
      },
      fields: { image: { 'en-US': link('used') } },
    },
    {
      sys: { id: 'a', contentType: { sys: { id: 'page' } } },
      fields: {
        body: {
          'de-DE': {
            nodeType: 'document',
            content: [
              {
                nodeType: 'embedded-asset-block',
                data: { target: link('embedded') },
              },
            ],
          },
        },
      },
    },
  ],
  assets: [
    { sys: { id: 'unused' } },
    { sys: { id: 'used', createdBy: 'someone' } },
    { sys: { id: 'embedded' } },
  ],
}

describe('the snapshot of an export', () => {
  const snapshot = snapshotOf(exported)

  it('keeps only the assets the entries link to, rich text included', () => {
    assert.deepEqual(
      snapshot.assets.map((asset) => asset.sys.id),
      ['embedded', 'used']
    )
  })

  it('gives every other locale the default one as its fallback', () => {
    assert.deepEqual(
      snapshot.locales.map(({ code, fallbackCode }) => [code, fallbackCode]),
      [
        ['en-US', null],
        ['de-DE', 'en-US'],
      ]
    )
  })

  it('leaves out what changes on every save, and keeps what publishing needs', () => {
    assert.deepEqual(snapshot.contentTypes[0]!.sys, {
      id: 'page',
      publishedVersion: 4,
    })
    assert.deepEqual(snapshot.entries[1]!.sys, {
      id: 'b',
      contentType: { sys: { id: 'page' } },
      publishedVersion: 1,
    })
    assert.deepEqual(snapshot.assets[1]!.sys, {
      id: 'used',
      publishedVersion: 1,
    })
  })

  it('is in a stable order', () => {
    assert.deepEqual(
      snapshot.entries.map((entry) => entry.sys.id),
      ['a', 'b']
    )
    assert.deepEqual(snapshotOf(exported), snapshot)
  })

  it('finds links at any depth', () => {
    assert.deepEqual([...linkedAssetIds([{ a: [{ b: link('x') }] }])], ['x'])
  })
})

describe('content type changes', () => {
  const of = (...types: [string, string][]) =>
    ({
      contentTypes: types.map(([id, name]) => ({ sys: { id }, name })),
    }) as unknown as Snapshot

  it('names added, changed and removed content types', () => {
    assert.deepEqual(
      contentTypeChanges(
        of(['page', 'Page'], ['link', 'Link'], ['old', 'Old']),
        of(['page', 'Page'], ['link', 'Link 2'], ['new', 'New'])
      ),
      { added: ['new'], changed: ['link'], removed: ['old'] }
    )
  })
})

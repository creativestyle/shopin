import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  contentTypeChanges,
  linkedAssetIds,
  withoutDangling,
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
    { sys: { id: 'draft' }, fields: [] },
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
    assert.deepEqual(snapshot.contentTypes[1]!.sys, {
      id: 'page',
      publishedVersion: 1,
    })
    assert.deepEqual(snapshot.contentTypes[0]!.sys, { id: 'draft' })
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

describe('links to what the snapshot leaves out', () => {
  const entry = (id: string) => ({
    sys: { type: 'Link', linkType: 'Entry', id },
  })
  const ids = new Set(['kept', 'image'])

  it('go from reference lists and single references', () => {
    assert.deepEqual(
      withoutDangling(
        {
          items: { 'en-US': [entry('kept'), entry('draft')] },
          one: { 'en-US': entry('draft'), 'de-DE': entry('kept') },
        },
        ids
      ),
      {
        items: { 'en-US': [entry('kept')] },
        one: { 'de-DE': entry('kept') },
      }
    )
  })

  it('leave rich text its hyperlink text and drop its embedded entries', () => {
    const text = { nodeType: 'text', value: 'see', marks: [], data: {} }
    assert.deepEqual(
      withoutDangling(
        [
          {
            nodeType: 'paragraph',
            content: [
              {
                nodeType: 'entry-hyperlink',
                data: { target: entry('draft') },
                content: [text],
              },
            ],
          },
          {
            nodeType: 'embedded-entry-block',
            data: { target: entry('draft') },
            content: [],
          },
          {
            nodeType: 'embedded-asset-block',
            data: { target: link('image') },
            content: [],
          },
        ],
        ids
      ),
      [
        { nodeType: 'paragraph', content: [text] },
        {
          nodeType: 'embedded-asset-block',
          data: { target: link('image') },
          content: [],
        },
      ]
    )
  })

  it('are left out of the snapshot of an export', () => {
    const carousel = snapshotOf({
      entries: [
        {
          sys: {
            id: 'carousel',
            contentType: { sys: { id: 'teaserCarousel' } },
          },
          fields: { carouselItems: { 'en-US': [entry('draft')] } },
        },
      ],
    }).entries[0]!
    assert.deepEqual(carousel['fields'], { carouselItems: { 'en-US': [] } })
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

  it('names none for a content type published again without a change', () => {
    const exportOf = (publishedVersion: number) => ({
      contentTypes: [{ sys: { id: 'page', publishedVersion }, name: 'Page' }],
    })
    assert.deepEqual(
      contentTypeChanges(snapshotOf(exportOf(3)), snapshotOf(exportOf(5))),
      { added: [], changed: [], removed: [] }
    )
  })
})

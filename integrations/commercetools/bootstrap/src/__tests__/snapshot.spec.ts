import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AttributeDefinitionDraft } from '@commercetools/platform-sdk'
import { forShop, KINDS, loadSnapshot } from '../snapshot'

const snapshot = loadSnapshot()

/** Every `{ typeId, key }` reference inside a draft. */
function references(value: unknown): { typeId: string; key: string }[] {
  if (!value || typeof value !== 'object') {
    return []
  }
  const { typeId, key } = value as { typeId?: unknown; key?: unknown }
  return typeof typeId === 'string' && typeof key === 'string'
    ? [{ typeId, key }]
    : Object.values(value).flatMap(references)
}

/** A reference's typeId → the kind it points to */
const TYPE_IDS: Record<string, string> = {
  'channel': 'channels',
  'type': 'types',
  'tax-category': 'tax-categories',
  'zone': 'zones',
}

describe('snapshot', () => {
  it('holds the stores us-store and eu-store, and no category or product', () => {
    assert.deepEqual(
      snapshot.stores.map((store) => store.key),
      ['us-store', 'eu-store']
    )
    assert.deepEqual([...snapshot.categories, ...snapshot.products], [])
  })

  it('every key is unique within its kind', () => {
    for (const kind of KINDS) {
      const keys = snapshot[kind.path].map((draft) => draft.key)
      assert.equal(new Set(keys).size, keys.length, kind.path)
    }
  })

  it('every reference names a key of a kind created before it', () => {
    const order = KINDS.map((kind) => kind.path as string)
    for (const kind of KINDS) {
      for (const draft of snapshot[kind.path]) {
        for (const { typeId, key } of references(draft)) {
          const target = TYPE_IDS[typeId]
          assert.ok(target, `${draft.key}: unknown typeId ${typeId}`)
          assert.ok(order.indexOf(target) < order.indexOf(kind.path))
          assert.ok(
            snapshot[target as keyof typeof snapshot].some(
              (other) => other.key === key
            ),
            `${kind.path}/${draft.key} → ${typeId} ${key}`
          )
        }
      }
    }
  })

  // A searchable attribute costs a place in the index: add one here only when shoppers search or filter by it
  it('only color and size are searchable, within the 50 per level that are indexed', () => {
    const searchable = snapshot['product-types'].map((type) => ({
      key: type.key,
      attributes: (type.attributes as AttributeDefinitionDraft[]).filter(
        (attribute) => attribute.isSearchable
      ),
    }))
    assert.deepEqual(
      searchable.map((type) => [type.key, type.attributes.map((a) => a.name)]),
      [['shopin-product', ['color', 'size']]]
    )
    for (const { attributes } of searchable) {
      const product = attributes.filter((a) => a.level === 'Product').length
      assert.ok(product <= 50)
      assert.ok(attributes.length - product <= 50)
    }
  })

  it('the shop part holds only the stores the shop uses, and their channels', () => {
    // a us-store with both languages: the shipped one has only en-US
    const both = {
      ...snapshot,
      stores: snapshot.stores.map((store) =>
        store.key === 'us-store'
          ? { ...store, languages: ['en-US', 'de-DE'] }
          : store
      ),
    }
    const part = forShop(both, { 'en-US': 'us-store', 'de-DE': 'us-store' })
    assert.deepEqual(
      [...part.stores, ...part.channels].map((draft) => draft.key),
      ['us-store', 'us-distribution']
    )
  })

  it('a language no store holds names snapshot/stores.json as the fix', () => {
    assert.throws(
      () => forShop(snapshot, { 'fr-FR': 'eu-store' }),
      /maps fr-FR to the store eu-store, whose languages are de-DE\. Fix: no store of the bootstrap has fr-FR; add a store holding it to snapshot\/stores\.json\.$/
    )
  })
})

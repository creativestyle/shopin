import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A commercetools draft from the snapshot; references inside it name other snapshot resources by key. */
export type Draft = { key: string } & Record<string, unknown>

/**
 * The kinds of resource, in the order they are created (a draft references only kinds before it). `refuse`: a
 * resource of this kind whose key is not in the snapshot stops the run. Categories and products have no file here:
 * any of them stops it.
 */
export const KINDS = [
  { path: 'channels', name: 'channel', refuse: true },
  { path: 'types', name: 'type', refuse: true },
  { path: 'product-types', name: 'product type', refuse: true },
  { path: 'tax-categories', name: 'tax category', refuse: true },
  { path: 'zones', name: 'zone', refuse: false },
  { path: 'shipping-methods', name: 'shipping method', refuse: true },
  { path: 'stores', name: 'store', refuse: true },
  { path: 'categories', name: 'category', refuse: true, file: false },
  { path: 'products', name: 'product', refuse: true, file: false },
] as const

export type Kind = (typeof KINDS)[number]['path']
export type Snapshot = Record<Kind, Draft[]>

const SNAPSHOT_DIR = join(__dirname, '..', 'snapshot')

/** Every resource in the snapshot files. */
export const loadSnapshot = (dir = SNAPSHOT_DIR): Snapshot =>
  Object.fromEntries(
    KINDS.map((kind) => [
      kind.path,
      'file' in kind
        ? []
        : (JSON.parse(
            readFileSync(join(dir, `${kind.path}.json`), 'utf8')
          ) as Draft[]),
    ])
  ) as Snapshot

/** What the shop needs created: only the stores it uses, and their channels. `storeKeys`: language → store key. */
export function forShop(
  snapshot: Snapshot,
  storeKeys: Readonly<Record<string, string>>
): Snapshot {
  const keys = Object.values(storeKeys)
  const unknown = keys.filter(
    (key) => !snapshot.stores.some((store) => store.key === key)
  )
  if (unknown.length) {
    throw new Error(
      `The shop config names the store ${unknown.join(', ')}; the bootstrap sets up only ${snapshot.stores.map((store) => store.key).join(', ')}. Use those keys in storeKeys or COMMERCETOOLS_STORE_KEYS.`
    )
  }
  const languagesOf = (key: string) =>
    snapshot.stores.find((store) => store.key === key)!.languages as string[]
  for (const [language, key] of Object.entries(storeKeys)) {
    if (!languagesOf(key).includes(language)) {
      const fit = snapshot.stores.find((store) =>
        languagesOf(store.key).includes(language)
      )
      throw new Error(
        `The shop config maps ${language} to the store ${key}, whose languages are ${languagesOf(key).join(', ')}. Fix: ${fit ? `map ${language} to ${fit.key} in storeKeys or COMMERCETOOLS_STORE_KEYS` : `no store of the bootstrap has ${language}; add a store holding it to snapshot/stores.json`}.`
      )
    }
  }
  const stores = snapshot.stores.filter((store) => keys.includes(store.key))
  const channels = new Set(
    stores
      .flatMap(
        (store) => (store.distributionChannels as { key: string }[]) ?? []
      )
      .map((channel) => channel.key)
  )
  return {
    ...snapshot,
    stores,
    channels: snapshot.channels.filter((channel) => channels.has(channel.key)),
  }
}

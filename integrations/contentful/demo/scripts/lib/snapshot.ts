/** A Contentful entity as the export tool writes it. */
export interface Entity {
  sys: {
    id: string
    type?: string
    contentType?: { sys: { id: string } }
    publishedVersion?: number
    [key: string]: unknown
  }
  [key: string]: unknown
}

export interface Locale extends Entity {
  code: string
  default?: boolean
  fallbackCode?: string | null
}

/** SHOPin's demo state: the content model, the locales and the demo content of one space. */
export interface Snapshot {
  locales: Locale[]
  contentTypes: Entity[]
  editorInterfaces: Entity[]
  entries: Entity[]
  assets: Entity[]
  tags: Entity[]
}

/** sys fields that change on every save or name the source space: left out so a refresh diffs only real changes */
const VOLATILE_SYS = [
  'space',
  'environment',
  'version',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'publishedAt',
  'publishedBy',
  'firstPublishedAt',
  'publishedCounter',
  'archivedAt',
  'archivedBy',
  'fieldStatus',
  'automationTags',
  'urn',
  // the delivery API's own fields
  'revision',
  'locale',
]

function stable<T extends Entity>(entity: T): T {
  const sys = Object.fromEntries(
    Object.entries(entity.sys).filter(([key]) => !VOLATILE_SYS.includes(key))
  ) as Entity['sys']
  return { ...entity, sys }
}

const byId = (a: Entity, b: Entity) => a.sys.id.localeCompare(b.sys.id)

/** Entries and assets come from the delivery API, which serves only published versions: the import publishes them. */
const published = <T extends Entity>(entity: T): T => ({
  ...entity,
  sys: { ...entity.sys, publishedVersion: 1 },
})

/** The ids of the assets `value` links to, at any depth (fields, rich text). */
export function linkedAssetIds(value: unknown, ids = new Set<string>()) {
  if (Array.isArray(value)) {
    value.forEach((item) => linkedAssetIds(item, ids))
  } else if (value && typeof value === 'object') {
    const sys = (value as { sys?: { type?: unknown; linkType?: unknown } }).sys
    if (sys?.type === 'Link' && sys.linkType === 'Asset') {
      ids.add(String((sys as { id?: unknown }).id))
    }
    Object.values(value).forEach((item) => linkedAssetIds(item, ids))
  }
  return ids
}

type Link = { sys: { type: 'Link'; linkType: string; id: string } }

const isLink = (value: unknown): value is Link => {
  const sys = (value as { sys?: { type?: unknown; linkType?: unknown } })?.sys
  return (
    sys?.type === 'Link' &&
    (sys.linkType === 'Entry' || sys.linkType === 'Asset')
  )
}

/**
 * `value` without its links to entries and assets not in `ids`, as the delivery API serves it: a rich-text hyperlink
 * keeps its text, an embedded entry or asset goes.
 */
export function withoutDangling(value: unknown, ids: Set<string>): unknown {
  const dangling = (link: unknown) => isLink(link) && !ids.has(link.sys.id)
  if (Array.isArray(value)) {
    return value.flatMap((item): unknown[] => {
      if (dangling(item)) {
        return []
      }
      const node = item as {
        nodeType?: unknown
        data?: { target?: unknown }
        content?: unknown
      }
      if (dangling(node?.data?.target)) {
        return String(node.nodeType).endsWith('hyperlink') &&
          Array.isArray(node.content)
          ? (withoutDangling(node.content, ids) as unknown[])
          : []
      }
      return [withoutDangling(item, ids)]
    })
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => !dangling(item))
        .map(([key, item]) => [key, withoutDangling(item, ids)])
    )
  }
  return value
}

/**
 * The snapshot of an export: only the assets the entries use, all published, no link to what it leaves out, every
 * other locale falling back to the default one, and in a stable order.
 */
export function snapshotOf(exported: Partial<Snapshot>): Snapshot {
  const present = new Set(
    [...(exported.entries ?? []), ...(exported.assets ?? [])].map(
      (entity) => entity.sys.id
    )
  )
  const entries = (exported.entries ?? [])
    .map((entry) => ({
      ...entry,
      fields: withoutDangling(entry['fields'], present),
    }))
    .map(stable)
    .map(published)
    .sort(byId)
  const used = linkedAssetIds(entries.map((entry) => entry['fields']))
  const fallback = exported.locales?.find((locale) => locale.default)?.code
  return {
    locales: (exported.locales ?? [])
      .map((locale) =>
        stable({
          ...locale,
          fallbackCode: locale.default ? null : (fallback ?? null),
        })
      )
      .sort((a, b) => Number(!!b.default) - Number(!!a.default)),
    // a republish without a change leaves the snapshot as it was; a draft type stays unpublished
    contentTypes: (exported.contentTypes ?? [])
      .map(stable)
      .map((type) => (type.sys.publishedVersion ? published(type) : type))
      .sort(byId),
    editorInterfaces: (exported.editorInterfaces ?? [])
      .map(stable)
      .sort((a, b) =>
        (a.sys.contentType?.sys.id ?? '').localeCompare(
          b.sys.contentType?.sys.id ?? ''
        )
      ),
    entries,
    assets: (exported.assets ?? [])
      .filter((asset) => used.has(asset.sys.id))
      .map(stable)
      .map(published)
      .sort(byId),
    tags: (exported.tags ?? []).map(stable).sort(byId),
  }
}

/** The content types a refresh added, changed or removed: what the release notes name. */
export function contentTypeChanges(before: Snapshot, after: Snapshot) {
  const old = new Map(
    before.contentTypes.map((type) => [type.sys.id, JSON.stringify(type)])
  )
  const now = new Map(
    after.contentTypes.map((type) => [type.sys.id, JSON.stringify(type)])
  )
  return {
    added: [...now.keys()].filter((id) => !old.has(id)),
    changed: [...now.keys()].filter(
      (id) => old.has(id) && old.get(id) !== now.get(id)
    ),
    removed: [...old.keys()].filter((id) => !now.has(id)),
  }
}

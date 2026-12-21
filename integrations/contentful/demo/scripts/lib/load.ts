import type { Snapshot } from './snapshot'

/** An entry or asset of a space, and whether it is published with no later change */
export interface SpaceItem {
  id: string
  published: boolean
}

/** A content type of a space, with the ids of its fields */
export interface SpaceType {
  id: string
  fields: string[]
}

/** What a space holds, as far as the refusal and the check after the import look */
export interface SpaceContent {
  contentTypes: SpaceType[]
  entries: (SpaceItem & { contentType: string })[]
  assets: SpaceItem[]
}

export interface DemoDataSteps {
  readSpace(): Promise<SpaceContent>
  importSnapshot(snapshot: Snapshot): Promise<void>
  log(line: string): void
}

const NAMED = 10

const named = (found: string[]) =>
  found.slice(0, NAMED).join(', ') +
  (found.length > NAMED ? ` and ${found.length - NAMED} more` : '')

const fieldIds = (type: Snapshot['contentTypes'][number]) =>
  ((type['fields'] ?? []) as { id: string }[]).map((field) => field.id)

/**
 * The content types and entries of `space` that are not in `snapshot`, each named: a content type with a snapshot id
 * counts when it has a field the snapshot's lacks.
 */
export function foreignContent(snapshot: Snapshot, space: SpaceContent) {
  const types = new Map(
    snapshot.contentTypes.map((type) => [type.sys.id, new Set(fieldIds(type))])
  )
  const entries = new Set(snapshot.entries.map((entry) => entry.sys.id))
  return [
    ...space.contentTypes.flatMap(({ id, fields }) => {
      const known = types.get(id)
      if (!known) {
        return [`content type "${id}"`]
      }
      const own = fields.filter((field) => !known.has(field))
      return own.length
        ? [`content type "${id}" (fields ${own.join(', ')})`]
        : []
    }),
    ...space.entries
      .filter(({ id }) => !entries.has(id))
      .map(({ id, contentType }) => `entry ${id} (${contentType})`),
  ]
}

export function refusal(found: string[]) {
  return (
    `The Contentful space holds content SHOPin did not create: ${named(found)}. Nothing was written. ` +
    'Load the demo state into an empty space and point CONTENTFUL_SPACE and CONTENTFUL_ENVIRONMENT at it.'
  )
}

/** The snapshot's entries and assets that `space` lacks or has not published, each named. */
export function notLoaded(snapshot: Snapshot, space: SpaceContent) {
  const published = new Set(
    [...space.entries, ...space.assets]
      .filter((item) => item.published)
      .map((item) => item.id)
  )
  return [
    ...snapshot.entries
      .filter((entry) => !published.has(entry.sys.id))
      .map((entry) => `entry ${entry.sys.id}`),
    ...snapshot.assets
      .filter((asset) => !published.has(asset.sys.id))
      .map((asset) => `asset ${asset.sys.id}`),
  ]
}

/**
 * Refuses a space with foreign content before any write, imports the snapshot, then reads the space back: every entry
 * and asset of the snapshot must be there and published. `false` when it did not load.
 */
export async function loadDemoData(
  snapshot: Snapshot,
  steps: DemoDataSteps
): Promise<boolean> {
  const found = foreignContent(snapshot, await steps.readSpace())
  if (found.length) {
    steps.log(refusal(found))
    return false
  }
  await steps.importSnapshot(snapshot)
  const missing = notLoaded(snapshot, await steps.readSpace())
  if (missing.length) {
    steps.log(
      `${missing.length} of the snapshot's entries and assets are missing or unpublished: ${named(missing)}. ` +
        'Run the command again: it updates what is there.'
    )
    return false
  }
  steps.log(
    `Loaded ${snapshot.contentTypes.length} content types, ${snapshot.entries.length} entries and ${snapshot.assets.length} assets, all published.`
  )
  return true
}

import type { Snapshot } from './snapshot'

/** What a space holds, as far as the refusal looks */
export interface SpaceContent {
  contentTypes: string[]
  entries: { id: string; contentType: string }[]
}

/** What the import tool reports as created or updated, per kind */
export type ImportResult = Partial<Record<keyof Snapshot, unknown[]>>

export interface DemoDataSteps {
  readSpace(): Promise<SpaceContent>
  importSnapshot(snapshot: Snapshot): Promise<ImportResult>
  log(line: string): void
}

const NAMED = 10

/** The content types and entries of `space` that are not in `snapshot`, each named. */
export function foreignContent(snapshot: Snapshot, space: SpaceContent) {
  const types = new Set(snapshot.contentTypes.map((type) => type.sys.id))
  const entries = new Set(snapshot.entries.map((entry) => entry.sys.id))
  return [
    ...space.contentTypes
      .filter((id) => !types.has(id))
      .map((id) => `content type "${id}"`),
    ...space.entries
      .filter(({ id }) => !entries.has(id))
      .map(({ id, contentType }) => `entry ${id} (${contentType})`),
  ]
}

export function refusal(found: string[]) {
  const named = found.slice(0, NAMED).join(', ')
  const more = found.length > NAMED ? ` and ${found.length - NAMED} more` : ''
  return (
    `The Contentful space holds content SHOPin did not create: ${named}${more}. Nothing was written. ` +
    'Load the demo state into an empty space and point CONTENTFUL_SPACE and CONTENTFUL_ENVIRONMENT at it.'
  )
}

/** Refuses a space with foreign content before any write, then imports the snapshot. `false` when it did not load. */
export async function loadDemoData(
  snapshot: Snapshot,
  steps: DemoDataSteps
): Promise<boolean> {
  const found = foreignContent(snapshot, await steps.readSpace())
  if (found.length) {
    steps.log(refusal(found))
    return false
  }
  const result = await steps.importSnapshot(snapshot)
  const assets = result.assets?.length ?? 0
  steps.log(
    `Loaded ${result.contentTypes?.length ?? 0} content types, ${result.entries?.length ?? 0} entries and ${assets} assets.`
  )
  // the import tool skips an asset whose processing failed with only a warning
  if (assets < snapshot.assets.length) {
    steps.log(
      `${snapshot.assets.length - assets} of ${snapshot.assets.length} assets did not load (warnings above). Run the command again: it updates what is there.`
    )
    return false
  }
  return true
}

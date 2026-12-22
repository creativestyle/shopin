// npm run snapshot: refreshes snapshot/space.json from the demo space (CONTENTFUL_SPACE, CONTENTFUL_ENVIRONMENT)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import contentfulExport from 'contentful-export'
import { SNAPSHOT_FILE } from './demo-data'
import { describeError } from './lib/errors'
import { contentTypeChanges, snapshotOf, type Snapshot } from './lib/snapshot'
import { managementToken, TOKEN_VARIABLE } from './lib/token'

async function main(): Promise<number> {
  const spaceId = process.env.CONTENTFUL_SPACE
  const environmentId = process.env.CONTENTFUL_ENVIRONMENT || 'master'
  if (!spaceId) {
    console.error('Set CONTENTFUL_SPACE in .env: the demo space to export.')
    return 1
  }
  const deliveryToken = process.env.CONTENTFUL_ACCESS_TOKEN
  if (!deliveryToken) {
    console.error(
      'Set CONTENTFUL_ACCESS_TOKEN in .env: the export reads the published entries and assets with it.'
    )
    return 1
  }
  const token = await managementToken(process.env)
  if (!token) {
    console.error(
      `No management token: set ${TOKEN_VARIABLE} in the environment, or run the command in a terminal to be asked for it.`
    )
    return 1
  }
  let exported
  try {
    exported = await contentfulExport({
      spaceId,
      environmentId,
      managementToken: token,
      // published versions only: with the management API alone, a published entry comes with its unpublished edits
      deliveryToken,
      saveFile: false,
      // its error log carries request headers
      errorLogFile: devNull,
      includeDrafts: false,
      includeArchived: false,
      skipRoles: true,
      skipWebhooks: true,
      includeExperienceOrchestration: false,
      useVerboseRenderer: true,
    })
  } catch (error) {
    console.error(`The export failed: ${describeError(error)}.`)
    return 1
  }
  const snapshot = snapshotOf(exported as Partial<Snapshot>)
  const before = existsSync(SNAPSHOT_FILE)
    ? (JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as Snapshot)
    : undefined
  writeFileSync(SNAPSHOT_FILE, `${JSON.stringify(snapshot, null, 2)}\n`)
  console.log(
    `Wrote snapshot/space.json: ${snapshot.contentTypes.length} content types, ${snapshot.entries.length} entries, ${snapshot.assets.length} assets.`
  )
  if (before) {
    const { added, changed, removed } = contentTypeChanges(before, snapshot)
    const lines = [
      ...added.map((id) => `  added: ${id}`),
      ...changed.map((id) => `  changed: ${id}`),
      ...removed.map((id) => `  removed: ${id}`),
    ]
    console.log(
      lines.length
        ? `Content type changes, for the release notes:\n${lines.join('\n')}`
        : 'No content type changed.'
    )
  }
  return 0
}

if (require.main === module) {
  void main().then((code) => {
    process.exitCode = code
  })
}

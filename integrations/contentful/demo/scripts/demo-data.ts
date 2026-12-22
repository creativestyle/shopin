// npm run demo-data: loads SHOPin's Contentful demo state (content model and demo content) from snapshot/space.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentfulSteps } from './lib/contentful'
import { describeError } from './lib/errors'
import { loadDemoData } from './lib/load'
import type { Snapshot } from './lib/snapshot'
import { managementToken, TOKEN_VARIABLE } from './lib/token'

export const SNAPSHOT_FILE = join(__dirname, '../../snapshot/space.json')

async function main(): Promise<number> {
  const spaceId = process.env.CONTENTFUL_SPACE
  const environmentId = process.env.CONTENTFUL_ENVIRONMENT || 'master'
  if (!spaceId) {
    console.error(
      'Set CONTENTFUL_SPACE in .env: the space to load the demo state into.'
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
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as Snapshot
  console.log(
    `Loading the SHOPin demo state into Contentful space ${spaceId}, environment ${environmentId}.`
  )
  try {
    const loaded = await loadDemoData(
      snapshot,
      contentfulSteps({ spaceId, environmentId, managementToken: token })
    )
    return loaded ? 0 : 1
  } catch (error) {
    console.error(`The demo state did not load: ${describeError(error)}.`)
    return 1
  }
}

if (require.main === module) {
  void main().then((code) => {
    process.exitCode = code
  })
}

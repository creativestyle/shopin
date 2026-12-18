import { devNull } from 'node:os'
import { createClient } from 'contentful-management'
import contentfulImport from 'contentful-import'
import type { DemoDataSteps, ImportResult, SpaceContent } from './load'
import type { Snapshot } from './snapshot'

export interface Target {
  spaceId: string
  environmentId: string
  managementToken: string
  /** Client options for the tests' local server (host, insecure) */
  client?: Record<string, unknown>
}

const PAGE = 1000

/** Every content type and entry id of the target, drafts and archived ones included. */
export async function readSpace(target: Target): Promise<SpaceContent> {
  const client = createClient(
    { accessToken: target.managementToken, ...target.client },
    {
      type: 'plain',
      defaults: {
        spaceId: target.spaceId,
        environmentId: target.environmentId,
      },
    }
  )
  const contentTypes = await client.contentType.getMany({
    query: { limit: PAGE },
  })
  const entries: SpaceContent['entries'] = []
  for (let skip = 0; ; skip += PAGE) {
    const page = await client.entry.getMany({
      query: { limit: PAGE, skip, select: 'sys.id,sys.contentType' },
    })
    entries.push(
      ...page.items.map(({ sys }) => ({
        id: sys.id,
        contentType: sys.contentType.sys.id,
      }))
    )
    if (skip + PAGE >= page.total) {
      break
    }
  }
  return {
    contentTypes: contentTypes.items.map(({ sys }) => sys.id),
    entries,
  }
}

/** The import tool's options: its error log, which carries request headers, goes nowhere; the errors print instead. */
export function importOptions(target: Target, snapshot: Snapshot) {
  return {
    spaceId: target.spaceId,
    environmentId: target.environmentId,
    managementToken: target.managementToken,
    // the tool changes what it is given
    content: structuredClone(snapshot),
    errorLogFile: devNull,
    includeExperienceOrchestration: false,
    useVerboseRenderer: true,
    ...target.client,
  }
}

export function contentfulSteps(target: Target): DemoDataSteps {
  return {
    readSpace: () => readSpace(target),
    importSnapshot: async (snapshot) =>
      (await contentfulImport(importOptions(target, snapshot))) as ImportResult,
    log: (line) => console.log(line),
  }
}

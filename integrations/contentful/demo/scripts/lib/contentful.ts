import { devNull } from 'node:os'
import { createClient } from 'contentful-management'
import contentfulImport from 'contentful-import'
import type { DemoDataSteps, SpaceContent } from './load'
import type { Snapshot } from './snapshot'

export interface Target {
  spaceId: string
  environmentId: string
  managementToken: string
  /** Client options for the tests' local server (host, insecure) */
  client?: Record<string, unknown>
}

const PAGE = 1000
const SYS = 'sys.id,sys.version,sys.publishedVersion'

interface ItemSys {
  id: string
  version?: number
  publishedVersion?: number
  contentType?: { sys: { id: string } }
}

/** Published, and not changed since: what the import leaves */
const isPublished = ({ version, publishedVersion }: ItemSys) =>
  !!publishedVersion && version === publishedVersion + 1

/** Every content type, entry and asset of the target, drafts and archived ones included. */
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
  const all = async (
    getMany: (
      query: object
    ) => Promise<{ items: { sys: ItemSys }[]; total: number }>,
    select: string
  ) => {
    const items: ItemSys[] = []
    for (let skip = 0; ; skip += PAGE) {
      const page = await getMany({ query: { limit: PAGE, skip, select } })
      items.push(...page.items.map(({ sys }) => sys))
      if (skip + PAGE >= page.total) {
        return items
      }
    }
  }
  const contentTypes = await client.contentType.getMany({
    query: { limit: PAGE },
  })
  const entries = await all(
    (params) => client.entry.getMany(params),
    `${SYS},sys.contentType`
  )
  // assets have no content type: asking for one is an InvalidQuery
  const assets = await all((params) => client.asset.getMany(params), SYS)
  return {
    contentTypes: contentTypes.items.map(({ sys, fields }) => ({
      id: sys.id,
      fields: fields.map((field) => field.id),
    })),
    entries: entries.map((sys) => ({
      id: sys.id,
      contentType: sys.contentType?.sys.id ?? '',
      published: isPublished(sys),
    })),
    assets: assets.map((sys) => ({ id: sys.id, published: isPublished(sys) })),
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

/** The import tool asks every space for Releases, and logs an organization without them as an error */
const NOT_ENABLED =
  /^Skipping .+ import: .+ is not enabled for this (organization|space)$/

/** Whether the import tool failed only on features the space's plan lacks: the check after the import decides. */
export function onlyNotEnabled(error: unknown) {
  const errors = (error as { errors?: unknown })?.errors
  return (
    Array.isArray(errors) &&
    errors.length > 0 &&
    errors.every((entry) =>
      NOT_ENABLED.test(
        String((entry as { error?: { message?: unknown } })?.error?.message)
      )
    )
  )
}

export function contentfulSteps(target: Target): DemoDataSteps {
  return {
    readSpace: () => readSpace(target),
    importSnapshot: async (snapshot) => {
      try {
        await contentfulImport(importOptions(target, snapshot))
      } catch (error) {
        if (!onlyNotEnabled(error)) {
          throw error
        }
      }
    },
    log: (line) => console.log(line),
  }
}

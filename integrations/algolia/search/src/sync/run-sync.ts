import { randomUUID } from 'node:crypto'
import type { IndexSettings } from 'algoliasearch'
import type { AlgoliaClient } from '../create-algolia-client'
import {
  LANGUAGES,
  buildFacetAttributes,
  mapToAlgoliaRecord,
} from '../mappers/algolia-record'
import { buildAlgoliaSortReplicas } from '../mappers/algolia-query-utils'
import { buildSearchableAttributes } from '../mappers/algolia-search-keywords'
import {
  createRead,
  fetchFilterableAttributes,
  fetchStoreSelections,
  productPages,
} from './commercetools-source'
import type { CommercetoolsConfig } from './commercetools-source'

// As the client's own replaceAllObjects waits: copying or moving a large index takes longer than the default 100
const TASK_RETRIES = 800

type AlgoliaRecord = Record<string, unknown>

export interface SyncOptions {
  commercetools: CommercetoolsConfig
  indexName: string
  storeKeys: Record<string, string>
  dryRun?: boolean
}

/** Indexes every published product; the live index changes only once all of them are read and saved. */
export async function runSync(
  { commercetools, indexName, storeKeys, dryRun }: SyncOptions,
  { fetch, algolia }: { fetch: typeof globalThis.fetch; algolia: AlgoliaClient }
): Promise<void> {
  console.log('Authenticating with commercetools...')
  const read = await createRead(commercetools, fetch)

  console.log('Fetching filterable attributes from product types...')
  const filterableAttributes = await fetchFilterableAttributes(read)
  console.log(
    `  Found ${filterableAttributes.length} filterable attributes:`,
    filterableAttributes.map((a) => a.name).join(', ')
  )

  console.log('Fetching store product selections...')
  const selectionsByLanguage = await fetchStoreSelections(read, storeKeys)

  let count = 0
  async function* recordPages(): AsyncGenerator<AlgoliaRecord[]> {
    console.log('Fetching products from commercetools...')
    for await (const products of productPages(read)) {
      count += products.length
      console.log(`  Fetched ${count} products`)
      yield products.map((product) =>
        mapToAlgoliaRecord(product, filterableAttributes, selectionsByLanguage)
      )
    }
    if (count === 0) {
      throw new Error(
        `commercetools returned no published products; the index "${indexName}" is unchanged.`
      )
    }
  }

  if (dryRun) {
    // eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
    for await (const _ of recordPages()) {
      // Read and mapped, not kept
    }
    console.log(`\nDry run: ${count} records mapped, skipping Algolia push.`)
    return
  }

  const attributesForFaceting = buildFacetAttributes(filterableAttributes)
  console.log('  attributesForFaceting:', attributesForFaceting.join(', '))
  await replaceIndex(algolia, indexName, recordPages(), {
    searchableAttributes: buildSearchableAttributes(LANGUAGES),
    typoTolerance: false,
    attributesForFaceting,
    userData: { filterableAttributes },
  })
  console.log(`Done! Index "${indexName}" replaced with ${count} records.`)
}

/**
 * The steps of the client's replaceAllObjects, one page at a time and with new settings: they and the records go to a
 * temporary index, which then replaces the live one.
 */
async function replaceIndex(
  algolia: AlgoliaClient,
  indexName: string,
  recordPages: AsyncIterable<AlgoliaRecord[]>,
  indexSettings: IndexSettings
): Promise<void> {
  // The write key's index restriction allows this prefix (SECURITY.md, "Access")
  const temporary = `${indexName}_tmp_${randomUUID()}`
  const wait = (index: string, taskID: number) =>
    algolia.waitForTask({ indexName: index, taskID, maxRetries: TASK_RETRIES })

  // The live index's settings, rules and synonyms, then the sync's own settings over them
  const configure = async () => {
    const copy = await algolia.operationIndex({
      indexName,
      operationIndexParams: {
        operation: 'copy',
        destination: temporary,
        scope: ['settings', 'rules', 'synonyms'],
      },
    })
    await wait(temporary, copy.taskID)
    const set = await algolia.setSettings({
      indexName: temporary,
      indexSettings,
    })
    await wait(temporary, set.taskID)
  }

  let move
  try {
    await configure()
    const taskIDs: number[] = []
    for await (const objects of recordPages) {
      const saved = await algolia.saveObjects({ indexName: temporary, objects })
      taskIDs.push(...saved.map(({ taskID }) => taskID))
    }
    for (const taskID of taskIDs) {
      await wait(temporary, taskID)
    }
    // Again: keeps what changed in the dashboard during the run
    await configure()
    move = await algolia.operationIndex({
      indexName: temporary,
      operationIndexParams: { operation: 'move', destination: indexName },
    })
  } catch (error) {
    await algolia.deleteIndex({ indexName: temporary }).catch(() => {
      console.warn(`The temporary index "${temporary}" is left; delete it.`)
    })
    throw error
  }

  try {
    await wait(temporary, move.taskID)
    // Only now: Algolia neither copies the replicas setting nor moves an index that has replicas
    const sortReplicas = buildAlgoliaSortReplicas(indexName, LANGUAGES)
    const replicas = sortReplicas.map((r) => `virtual(${r.indexName})`)
    const set = await algolia.setSettings({
      indexName,
      indexSettings: { replicas },
    })
    // A ranking needs its replica to exist
    await wait(indexName, set.taskID)
    // Configure each virtual replica with its custom ranking
    for (const { indexName, ranking } of sortReplicas) {
      await algolia.setSettings({
        indexName,
        indexSettings: { customRanking: ranking },
      })
      console.log(`  Configured replica: ${indexName}`)
    }
  } catch (error) {
    throw new Error(
      `The new records were sent to "${indexName}", but the sync did not finish. Check it and run the sync again.`,
      { cause: error }
    )
  }
}

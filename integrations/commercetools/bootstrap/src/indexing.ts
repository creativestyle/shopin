import type { Project as ProjectSettings } from '@commercetools/platform-sdk'
import type { Call } from './commercetools'

export type Wait = { everyMs: number; limitMs: number }

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * Switches on Product Search indexing when it is off (project update action `changeProductSearchIndexingEnabled`,
 * mode `ProductsSearch`), then waits until its status reads `Activated`. Status values (`Activated`, `Deactivated`,
 * `Indexing`) and the action: `SearchIndexingConfigurationStatus`, `ProjectChangeProductSearchIndexingEnabledAction`
 * in @commercetools/platform-sdk (generated from the commercetools API reference).
 */
export async function switchOnIndexing(
  call: Call,
  log: (line: string) => void,
  wait: Wait = { everyMs: 10_000, limitMs: 10 * 60_000 }
): Promise<void> {
  const status = async () => {
    const settings = await call<ProjectSettings>('GET', '')
    return {
      version: settings.version,
      status: settings.searchIndexing?.productsSearch?.status,
    }
  }
  let project = await status()
  if (project.status === 'Activated') {
    log('Product Search indexing: already on.')
    return
  }
  if (project.status !== 'Indexing') {
    await call('POST', '', {
      version: project.version,
      actions: [
        {
          action: 'changeProductSearchIndexingEnabled',
          enabled: true,
          mode: 'ProductsSearch',
        },
      ],
    })
    log('Product Search indexing: switched on, waiting for it to finish.')
  }
  for (let waited = 0; waited < wait.limitMs; waited += wait.everyMs) {
    await sleep(wait.everyMs)
    project = await status()
    if (project.status === 'Activated') {
      log('Product Search indexing finished.')
      return
    }
    if (project.status !== 'Indexing') {
      throw new Error(
        `Product Search indexing did not start (status ${project.status}): switch it on in the Merchant Center (Settings > Project settings) and run again.`
      )
    }
  }
  log(
    `Product Search indexing: still indexing after ${wait.limitMs / 60_000} min; the Merchant Center shows when it is done.`
  )
}

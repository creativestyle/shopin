import type { Project as ProjectSettings } from '@commercetools/platform-sdk'
import type { Call } from './commercetools'
import { KINDS, type Kind, type Snapshot } from './snapshot'

/** The most a commercetools query answers in one page. */
const PAGE = 500

type Page = { results: { id: string; key?: string }[]; total?: number }

/** The keys present per kind, read once (one page per kind) before any write. */
export type Present = Record<Kind, Set<string>>

/** Reads every kind before any write: the snapshot keys present, and each resource of a refused kind whose key is
 * not in the snapshot (or that has no key). */
export async function inspect(
  call: Call,
  snapshot: Snapshot
): Promise<{ present: Present; foreign: string[] }> {
  const foreign: string[] = []
  const present = {} as Present
  for (const kind of KINDS) {
    const page = await call<Page>(
      'GET',
      `/${kind.path}?limit=${PAGE}&withTotal=true`
    )
    const keys = new Set(snapshot[kind.path].map((draft) => draft.key))
    present[kind.path] = new Set(
      page.results.flatMap(({ key }) => (key && keys.has(key) ? [key] : []))
    )
    const others = page.results.filter(({ key }) => !key || !keys.has(key))
    const more = (page.total ?? page.results.length) - page.results.length
    if (kind.refuse && (others.length || more > 0)) {
      foreign.push(
        `${kind.name} ${others.map(({ key, id }) => key ?? `without a key (id ${id})`).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
      )
    }
  }
  return { present, foreign }
}

/** Creates, in order, each snapshot resource whose key is not present; returns how many per kind. Nothing else writes. */
export async function createMissing(
  call: Call,
  snapshot: Snapshot,
  present: Present
): Promise<{ kind: string; created: number; kept: number }[]> {
  const report = []
  for (const kind of KINDS) {
    let created = 0
    for (const draft of snapshot[kind.path]) {
      if (present[kind.path].has(draft.key)) {
        continue
      }
      await call('POST', `/${kind.path}`, draft).catch((error: Error) => {
        throw new Error(
          `Creating ${kind.name} ${draft.key} failed: ${error.message}. Run again to continue.`
        )
      })
      created++
    }
    const kept = snapshot[kind.path].length - created
    report.push({ kind: kind.name, created, kept })
  }
  return report
}

/**
 * The languages, countries and currencies the shop's part uses that the project settings lack: commercetools refuses
 * a Store with a language the project lacks (ProjectNotConfiguredForLanguages), so these are checked before any write.
 */
export async function lackingSettings(
  call: Call,
  shop: Snapshot
): Promise<string[]> {
  const settings = await call<ProjectSettings>('GET', '')
  const lacking = (has: readonly string[], needs: string[]) =>
    [...new Set(needs)].filter((need) => !has.includes(need))
  return [
    ...lacking(
      settings.languages,
      shop.stores.flatMap((store) => store.languages as string[])
    ),
    ...lacking(
      settings.countries,
      shop.stores.flatMap((store) =>
        (store.countries as { code: string }[]).map(({ code }) => code)
      )
    ),
    ...lacking(
      settings.currencies,
      [
        ...JSON.stringify(shop['shipping-methods']).matchAll(
          /"currencyCode":"(\w+)"/g
        ),
      ].map((match) => match[1]!)
    ),
  ]
}

import type { Category, Integration, Requirement } from '@core/integration-kit'

/**
 * The switch's view of its lists, and the one place a choice becomes providers (BFF per request, storefront
 * variants, the /setup panel). Pure: the storefront's panel imports it too.
 */

export interface ProviderOption {
  id: string
  /** Set at boot when this provider cannot serve: its variables are missing or its credentials check failed. */
  unavailable?: string
  /** The integration's name (its descriptor's `label`; the id when it has none). */
  label: string
  /** What it does (its descriptor's `description`), when it says. */
  description?: string
  requires?: Requirement
}

export interface CategoryView {
  category: Category
  /** Request header the storefront sends for this category, e.g. `X-Search-Provider`. */
  header: string
  /** Cookie the switcher writes for this category, e.g. `shopin-search`. */
  cookie: string
  defaultProvider: string
  options: ProviderOption[]
}

export type ProviderView = CategoryView[]
export type Selection = Partial<Record<Category, string>>

export interface Resolution {
  providers: Selection
  /** Per unavailable category, the reason as one line (logs, 503 messages, /setup). */
  unavailable: Partial<Record<Category, string>>
}

/**
 * In the `search` list: the product search of this request's commerce provider, the search a shop without a search
 * integration gets. It is no integration, so the switch serves it itself.
 */
export const COMMERCE_SEARCH = 'commerce'

const COMMERCE_SEARCH_LABEL = "The commerce platform's own product search"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Listed = Integration<string, any>

/**
 * The categories to switch, in the order given, each with its integrations (the first is the default); the search
 * list may also name `COMMERCE_SEARCH` (`providerSwitch` refuses it in another list).
 */
export type Lists = Partial<
  Record<Category, readonly (Listed | typeof COMMERCE_SEARCH)[]>
>

/** The integrations of a list (`COMMERCE_SEARCH` is none). */
export const integrationsOf = (list: Lists[keyof Lists]): Listed[] =>
  (list ?? []).filter((i): i is Listed => i !== COMMERCE_SEARCH)

export function providerView(lists: Lists): ProviderView {
  return (
    Object.entries(lists) as [Category, readonly (Listed | string)[]][]
  ).map(([category, list]) => {
    const options = list.map(
      (entry): ProviderOption =>
        typeof entry === 'string'
          ? { id: entry, label: COMMERCE_SEARCH_LABEL }
          : {
              id: entry.id,
              label: entry.label ?? entry.id,
              ...(entry.description ? { description: entry.description } : {}),
              ...(entry.requires?.[category]
                ? { requires: entry.requires[category] }
                : {}),
            }
    )
    return {
      category,
      header: `X-${category[0]!.toUpperCase()}${category.slice(1)}-Provider`,
      cookie: `shopin-${category}`,
      defaultProvider: options[0]!.id,
      options,
    }
  })
}

/**
 * Whether `option` can serve next to `providers`. A need on a category the switch does not list (`switched`
 * leaves it out) is the shop config's: the kit checks it against the provider serving that category.
 */
export function fits(
  option: ProviderOption,
  providers: Selection,
  switched?: ReadonlySet<Category>
): boolean {
  return (
    !option.unavailable &&
    (
      Object.entries(option.requires?.needs ?? {}) as [Category, string][]
    ).every(([c, p]) => providers[c] === p || (switched && !switched.has(c)))
  )
}

/** Why a provider cannot serve whatever the selection: the code the BFF marked it with at boot, with its name. */
function ownUnavailability(option: ProviderOption): string | undefined {
  return option.unavailable
    ? `${option.label}: ${option.unavailable}`
    : undefined
}

/**
 * The categories in an order where each comes after the switched categories its options need (`auth` after
 * `commerce` whichever comes first in the lists); otherwise, and for a cycle, in list order.
 */
function needsFirst(view: ProviderView): ProviderView {
  const pending = [...view]
  const ordered: CategoryView[] = []
  while (pending.length) {
    const ready = pending.findIndex((c) =>
      c.options.every((o) =>
        Object.keys(o.requires?.needs ?? {}).every(
          (n) => n === c.category || !pending.some((p) => p.category === n)
        )
      )
    )
    ordered.push(...pending.splice(Math.max(ready, 0), 1))
  }
  return ordered
}

/** The chosen provider if its requirements are met, else the first one whose are. */
export function resolveProviders(
  view: ProviderView,
  chosen: Partial<Record<string, string | undefined>>
): Resolution {
  const providers: Selection = {}
  const unavailable: Partial<Record<Category, string>> = {}
  const switched = new Set(view.map((c) => c.category))
  for (const c of needsFirst(view)) {
    const wanted = c.options.find((o) => o.id === chosen[c.category])
    const ordered = wanted
      ? [wanted, ...c.options.filter((o) => o !== wanted)]
      : c.options
    const pick = ordered.find((o) => fits(o, providers, switched))
    if (pick) {
      providers[c.category] = pick.id
    } else {
      const o = wanted ?? c.options.find((x) => x.unavailable) ?? c.options[0]
      unavailable[c.category] =
        (o && ownUnavailability(o)) ?? o?.requires?.reason ?? 'not configured'
    }
  }
  return { providers, unavailable }
}

export interface SwitcherOption {
  id: string
  /** The integration's name: what serves the shop with this provider. */
  label: string
  /** What it does ('' when its descriptor has no description). */
  description: string
  selected: boolean
  /**
   * Set when this provider cannot be chosen now: it cannot serve at all (its name and the code the BFF marked it
   * with), or the current selection of the other categories rules it out (its requirement's reason).
   */
  disabledReason?: string
}

export interface SwitcherCategory {
  category: Category
  cookie: string
  unavailable?: string
  options: SwitcherOption[]
}

/** The switcher's rows: every configured category, its providers with labels, and what is ruled out, with the reasons. */
export function switcherOptions(
  view: ProviderView,
  chosen: Partial<Record<string, string | undefined>>
): SwitcherCategory[] {
  const { providers, unavailable } = resolveProviders(view, chosen)
  const switched = new Set(view.map((v) => v.category))
  return view.map((c) => ({
    category: c.category,
    cookie: c.cookie,
    ...(unavailable[c.category]
      ? { unavailable: unavailable[c.category] }
      : {}),
    options: c.options.map((o) => ({
      id: o.id,
      label: o.label,
      description: o.description ?? '',
      selected: providers[c.category] === o.id,
      ...disabled(o),
    })),
  }))

  /** Why an option cannot be chosen: its own unavailability first, else the pairing its requirement rules out. */
  function disabled(o: ProviderOption): Pick<SwitcherOption, 'disabledReason'> {
    const own = ownUnavailability(o)
    if (own) {
      return { disabledReason: own }
    }
    if (fits(o, providers, switched)) {
      return {}
    }
    return { disabledReason: o.requires!.reason }
  }
}

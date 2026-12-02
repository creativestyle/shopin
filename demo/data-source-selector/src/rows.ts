import {
  CATEGORIES,
  decodeSelection,
  encodeSelection,
  pairingError,
  type Category,
  type Selection,
} from '@core/integration-kit'

/** An installed integration, as setup writes it for the switcher: its declared name and description. */
export interface InstalledChoice {
  id: string
  name: string
  description: string
  requires?: Partial<Record<Category, string>>
}

/** What the switcher offers: setup writes it from the installed descriptors. */
export interface SwitcherBuild {
  integrations: Record<Category, InstalledChoice[]>
  /** Every selection that can work, encoded */
  selections: string[]
}

export interface Option extends InstalledChoice {
  selected: boolean
  /** The selection choosing this option leads to; absent when no installed combination can use it */
  selection?: string
  /** Other categories that switch with it, so the pairing holds (shown before choosing) */
  alsoSwitches: Category[]
  /** Why it cannot be chosen */
  reason?: string
}

export interface Row {
  category: Category
  options: Option[]
}

const changed = (from: Selection, to: Selection) =>
  CATEGORIES.filter((category) => from[category] !== to[category])

/** The switcher's rows for a visitor on `current` (an encoded selection). */
export function buildRows(build: SwitcherBuild, current: string): Row[] {
  const now = decodeSelection(current) ?? {}
  const valid = build.selections.map((s) => decodeSelection(s)!)
  const available = CATEGORIES.flatMap((category) =>
    build.integrations[category].map(({ id, requires }) => ({
      id,
      descriptor: { category, requires },
    }))
  )
  return CATEGORIES.filter(
    (category) => build.integrations[category].length
  ).map((category) => ({
    category,
    options: build.integrations[category].map((choice) => {
      const wanted = { ...now, [category]: choice.id }
      // the valid selection with this choice that changes the fewest other categories
      const [closest] = valid
        .filter((s) => s[category] === choice.id)
        .sort((a, b) => changed(now, a).length - changed(now, b).length)
      return {
        ...choice,
        selected: now[category] === choice.id,
        ...(closest
          ? {
              selection: encodeSelection(closest),
              alsoSwitches: changed(now, closest).filter((c) => c !== category),
            }
          : {
              alsoSwitches: [],
              reason: pairingError(wanted, available) ?? 'Not available',
            }),
      }
    }),
  }))
}

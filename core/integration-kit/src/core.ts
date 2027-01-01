/**
 * The kit's core: checking a shop config and the demo's selections. For setup, the BFF, the storefront and the demo,
 * never for an integration: its `@core/integration-kit/core` import fails the boundary lint and the type check.
 */
import {
  CATEGORIES,
  type Category,
  type IntegrationDescriptor,
  type IntegrationOptions,
} from './index'
import {
  ReturnsSettingsSchema,
  type ReturnsSettings,
} from '@core/contracts/order/return'

export const REQUIRED_CATEGORIES: readonly Category[] = ['commerce']

/** An integration package found in the repository. */
export interface AvailableIntegration {
  /** Its folder name under `integrations/`, the name the shop config uses. */
  id: string
  descriptor: IntegrationDescriptor<string>
}

/** The config checked against the available integrations: per category, the ids in use (first = default). */
export interface ResolvedShop {
  demo: boolean
  allowDemoInProduction?: true
  categories: Record<Category, string[]>
  /** The shop's own categories, each declared one with the ids in use (none: empty) */
  own: Record<string, string[]>
  /** Per category (SHOPin's or the shop's own) and integration id, the options the config gives it. */
  options: Partial<Record<string, Record<string, IntegrationOptions>>>
  /** The config's returns settings; none: returns are off. */
  returns?: ReturnsSettings
}

export type ResolveResult =
  | { ok: true; shop: ResolvedShop }
  | { ok: false; errors: string[] }

const isChoiceWithOptions = (
  choice: unknown
): choice is { use: string; options: IntegrationOptions } =>
  !!choice &&
  typeof choice === 'object' &&
  typeof (choice as { use?: unknown }).use === 'string' &&
  !!(choice as { options?: unknown }).options &&
  typeof (choice as { options?: unknown }).options === 'object'

const isCategory = (key: string): key is Category =>
  (CATEGORIES as readonly string[]).includes(key)

/** The config's keys that are not categories, with what a config that leaves one out gets (docs/shop-config.md). */
export const SETTINGS = {
  demo: { required: true },
  categories: { default: [] },
  returns: { default: undefined },
  allowDemoInProduction: { default: false },
} as const
const SETTINGS_KEYS = Object.keys(SETTINGS)

const isKeyName = (name: string) => /^[a-z][a-z0-9]*$/.test(name)
const RESERVED = [...CATEGORIES, ...SETTINGS_KEYS.filter(isKeyName)]

const isOwnCategory = (name: unknown): name is string =>
  typeof name === 'string' &&
  isKeyName(name) &&
  !isCategory(name) &&
  !SETTINGS_KEYS.includes(name)

/** SHOPin's categories and the shop's own the config declares (`categories`), as far as they can be one. */
export function knownCategories(config: unknown): string[] {
  const declared = (config as { categories?: unknown } | undefined)?.categories
  return [
    ...CATEGORIES,
    ...(Array.isArray(declared) ? declared.filter(isOwnCategory) : []),
  ]
}

const list = (items: readonly string[]) =>
  items.length ? items.join(', ') : '(none)'

/** What a pairing check needs to know of an integration. */
export type PairingInfo = {
  id: string
  descriptor: Pick<IntegrationDescriptor<string>, 'category' | 'requires'>
}

/** The first integration whose `requires` the given choice breaks: which one, and what it needs instead. */
export function unmetRequirement<C extends string = Category>(
  choice: Partial<Record<C | Category, string>>,
  available: readonly PairingInfo[]
):
  | { category: C | Category; id: string; needed: Category; neededId: string }
  | undefined {
  // Every category of the choice, a shop's own ones included
  for (const category of Object.keys(choice) as (C | Category)[]) {
    const id = choice[category]
    const descriptor = available.find(
      (a) => a.id === id && a.descriptor.category === category
    )?.descriptor
    for (const [needed, neededId] of Object.entries(
      descriptor?.requires ?? {}
    )) {
      if (choice[needed as Category] !== neededId) {
        return { category, id: id!, needed: needed as Category, neededId }
      }
    }
  }
  return undefined
}

/** The first integration whose `requires` the given choice breaks, as an error that names the fix. */
export function pairingError<C extends string = Category>(
  choice: Partial<Record<C | Category, string>>,
  available: readonly PairingInfo[]
): string | undefined {
  const unmet = unmetRequirement(choice, available)
  if (!unmet) {
    return undefined
  }
  const { category, id, needed, neededId } = unmet
  const actual = choice[needed]
  // Both ways out, each one command: keep the partner and switch this category to one that works with it,
  // or switch the partner too
  const keep = available
    .filter(
      (a) =>
        a.descriptor.category === category &&
        [undefined, actual].includes(a.descriptor.requires?.[needed])
    )
    .map(
      (a) =>
        `npm run use ${actual ? `${needed} ${actual} ` : ''}${category} ${a.id}`
    )
  const fixes = [...keep, `npm run use ${category} ${id} ${needed} ${neededId}`]
  return (
    `${category} "${id}" requires ${needed} "${neededId}" (configured: ${actual ? `"${actual}"` : 'none'}). ` +
    `Fix: ${fixes.join(', or ')}.`
  )
}

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The config's keys named like a variable an integration marks as secret, as errors without the value: its full name
 * anywhere, its name without the vendor's prefix in that vendor's own entries and at the top level.
 */
function secretErrors(
  config: object,
  available: readonly AvailableIntegration[]
): string[] {
  const errors: string[] = []
  /** `vendor`: whose short names count; none: every vendor's */
  const check = (value: unknown, where: string, vendor?: string) => {
    for (const [key, inner] of Object.entries(
      value && typeof value === 'object' ? value : {}
    )) {
      const variable = available.flatMap(({ id, descriptor }) =>
        (descriptor.secrets ?? []).filter(
          (secret) =>
            plain(key) === plain(secret) ||
            ([undefined, id].includes(vendor) &&
              (plain(id + key) === plain(secret) ||
                descriptor.options?.[key]?.env === secret))
        )
      )[0]
      if (variable) {
        errors.push(
          `${where}"${key}" is a secret, and the shop config is committed. Fix: remove it and set ${variable} in .env or the environment; if it was committed, replace the secret.`
        )
      } else {
        check(inner, where, vendor)
      }
    }
  }
  const known = [...knownCategories(config), ...SETTINGS_KEYS]
  for (const [key, value] of Object.entries(config)) {
    if (!known.includes(key)) {
      check({ [key]: undefined }, '')
    }
    for (const choice of [value].flat()) {
      const use = (choice as { use?: string } | undefined)?.use ?? ''
      check(choice, use ? `${key} "${use}": ` : `${key}: `, use)
    }
  }
  return errors
}

/**
 * Checks a shop config against the available integrations. Every problem comes back with its fix, so setup can
 * refuse before it writes or installs anything.
 */
/** An integration id (its folder): a part of an encoded selection, so lowercase letters, digits and dashes only. */
const isIntegrationId = (id: string) => /^[a-z0-9-]+$/.test(id) && id !== NONE

export function resolveShop(
  config: unknown,
  available: readonly AvailableIntegration[],
  /** The variables set to a non-empty value (.env, the environment): setup passes them. Without them (the BFF at
   * start, before .env is read) an option a variable can give is left to the integration's own check. */
  setEnv?: ReadonlySet<string>
): ResolveResult {
  const errors: string[] = []
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ok: false, errors: ['The shop config must export an object.'] }
  }
  // Alone: another error could advise where to put the secret in the config
  const secrets = secretErrors(config, available)
  if (secrets.length) {
    return { ok: false, errors: secrets }
  }
  for (const id of new Set(available.map((a) => a.id))) {
    if (!isIntegrationId(id)) {
      errors.push(
        `integrations/${id}: an integration folder is named in lowercase letters, digits and dashes, and not "${NONE}" (the name is part of a selection, e.g. in URLs).`
      )
    }
  }
  const entries = Object.entries(config)
  const demoValue = (config as { demo?: unknown }).demo
  if (typeof demoValue !== 'boolean') {
    errors.push('demo must be true or false.')
  }
  const demo = demoValue === true
  const { allowDemoInProduction = SETTINGS.allowDemoInProduction.default } =
    config as { allowDemoInProduction?: unknown }
  if (typeof allowDemoInProduction !== 'boolean') {
    errors.push('allowDemoInProduction must be true or false.')
  }

  const declared =
    (config as { categories?: unknown }).categories ??
    SETTINGS.categories.default
  if (!Array.isArray(declared)) {
    errors.push(
      "categories must list the shop's own categories, e.g. categories: ['reviews']."
    )
  }
  for (const name of Array.isArray(declared) ? declared : []) {
    if (!isOwnCategory(name)) {
      errors.push(
        `categories: "${String(name)}" cannot be a shop's own category; name it in lowercase letters and digits, starting with a letter (it is a key in generated code), and not ${RESERVED.slice(0, -1).join(', ')} or ${RESERVED.at(-1)}.`
      )
    }
  }
  const allowed = knownCategories(config)
  const categories = Object.fromEntries(
    CATEGORIES.map((c) => [c, [] as string[]])
  ) as Record<Category, string[]>
  const own: Record<string, string[]> = Object.fromEntries(
    allowed.filter((c) => !isCategory(c)).map((c) => [c, []])
  )
  const options: ResolvedShop['options'] = {}

  const returns = ReturnsSettingsSchema.optional().safeParse(
    (config as { returns?: unknown }).returns
  )
  if (!returns.success) {
    errors.push(
      ...returns.error.issues.map(
        (issue) =>
          `returns${issue.path.map((p) => `.${String(p)}`).join('')}: ${issue.message}. Fix: e.g. returns: { enabled: true, windowDays: 30, cost: { EUR: 0 } } (cost in minor units, 0 = free).`
      )
    )
  }

  for (const [key, value] of entries) {
    if (SETTINGS_KEYS.includes(key)) {
      continue
    }
    if (!allowed.includes(key)) {
      errors.push(
        `Unknown category "${key}". Known categories: ${allowed.join(', ')}. Fix: use one of them, or declare it in the shop config: categories: ['${key}'].`
      )
      continue
    }
    const choices: unknown[] = Array.isArray(value) ? value : [value]
    const ids = choices.map((c) => (isChoiceWithOptions(c) ? c.use : c))
    if (
      ids.length === 0 ||
      !ids.every((id): id is string => typeof id === 'string')
    ) {
      // { use, storeKeys } for { use, options: { storeKeys } }: name the shape rather than the integration
      const unwrapped = choices.find(
        (c): c is { use: string } =>
          typeof (c as { use?: unknown })?.use === 'string' &&
          Object.keys(c as object).some((k) => k !== 'use' && k !== 'options')
      )
      const extra =
        unwrapped &&
        Object.keys(unwrapped).find((k) => k !== 'use' && k !== 'options')
      errors.push(
        unwrapped
          ? `${key}: options go under options, e.g. ${key}: { use: '${unwrapped.use}', options: { ${extra}: … } }.`
          : `${key} must name an integration, e.g. ${key}: '${available.find((a) => a.descriptor.category === key)?.id ?? 'mock'}'.`
      )
      continue
    }
    if (ids.length > 1 && !isCategory(key)) {
      errors.push(
        `${key} lists ${ids.length} integrations; a shop's own category uses one, also with the demo. Fix: keep one.`
      )
    } else if (ids.length > 1 && !demo) {
      errors.push(
        `${key} lists ${ids.length} integrations; a shop uses one per category. Fix: keep one, or npm run use demo.`
      )
    }
    const known = available
      .filter((a) => a.descriptor.category === key)
      .map((a) => a.id)
    for (const id of ids) {
      if (!known.includes(id)) {
        errors.push(
          `No ${key} integration "${id}". Available for ${key}: ${list(known)}.`
        )
      }
    }
    for (const choice of choices) {
      const id = isChoiceWithOptions(choice) ? choice.use : choice
      const given = isChoiceWithOptions(choice) ? choice.options : {}
      const required = Object.entries(
        available.find((a) => a.id === id && a.descriptor.category === key)
          ?.descriptor.options ?? {}
      ).filter(
        ([name, option]) =>
          option.required &&
          !(name in given) &&
          !(option.env && (!setEnv || setEnv.has(option.env)))
      )
      for (const [name, { env }] of required) {
        errors.push(
          `${key} "${id}" needs the option "${name}"${env ? ` or ${env}` : ''}. Fix: give it in the shop config, e.g. ${key}: { use: '${id}', options: { ${name}: … } }${env ? `, or set ${env} in .env` : ''}.`
        )
      }
    }
    for (const choice of choices.filter(isChoiceWithOptions)) {
      const optionNames = Object.keys(
        available.find(
          (a) => a.id === choice.use && a.descriptor.category === key
        )?.descriptor.options ?? {}
      )
      for (const name of Object.keys(choice.options)) {
        if (!optionNames.includes(name)) {
          errors.push(
            `${key} "${choice.use}" has no option "${name}". Its options: ${list(optionNames)}.`
          )
        }
      }
      ;(options[key] ??= {})[choice.use] = choice.options
    }
    const used = [...new Set(ids)]
    if (isCategory(key)) {
      categories[key] = used
    } else {
      own[key] = used
    }
  }

  for (const category of REQUIRED_CATEGORIES) {
    // A category given in a shape not understood already has its error
    if (!categories[category].length && !(category in config)) {
      const known = available
        .filter((a) => a.descriptor.category === category)
        .map((a) => a.id)
      errors.push(
        `${category} is required. Fix: npm run use ${category} <integration> (available: ${list(known)}).`
      )
    }
  }

  if (!errors.length) {
    // The default of every category, a shop's own ones included: their pairings hold too
    const defaults: Partial<Record<string, string>> = Object.fromEntries(
      Object.entries({ ...categories, ...own }).map(([c, ids]) => [c, ids[0]])
    )
    const pairing = pairingError(defaults, available)
    if (pairing) {
      errors.push(pairing)
    }
  }

  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        shop: {
          demo,
          ...(allowDemoInProduction === true && { allowDemoInProduction }),
          categories,
          own,
          options,
          ...(returns.data && { returns: returns.data }),
        },
      }
}

/** One integration per category (`undefined`: the category is left out), as a demo visitor picks them. */
export type Selection = Partial<Record<Category, string>>

const NONE = 'none'

/** A selection as one URL-safe value (`commerce_search_cms_psp_auth_bot-protection`; no dots: the storefront's proxy skips paths with a dot), for the demo cookie, header and variant. */
export function encodeSelection(selection: Selection): string {
  return CATEGORIES.map((category) => selection[category] ?? NONE).join('_')
}

export function decodeSelection(value: string): Selection | undefined {
  const ids = value.split('_')
  if (
    ids.length !== CATEGORIES.length ||
    ids.some((id) => id !== NONE && !isIntegrationId(id))
  ) {
    return undefined
  }
  return Object.fromEntries(
    CATEGORIES.flatMap((category, i) =>
      ids[i] === NONE ? [] : [[category, ids[i]]]
    )
  ) as Selection
}

/** The config's defaults: the first integration of each category. */
export function defaultSelection(shop: ResolvedShop): Selection {
  return Object.fromEntries(
    CATEGORIES.flatMap((category) => {
      const [first] = shop.categories[category]
      return first ? [[category, first]] : []
    })
  ) as Selection
}

/**
 * Whether a visitor may use a selection: each category picks one of the shop's integrations for it (or none where
 * the shop leaves the category out), and every pairing holds.
 */
export function isValidSelection(
  selection: Selection,
  shop: ResolvedShop,
  available: readonly PairingInfo[]
): boolean {
  return (
    CATEGORIES.every((category) => {
      const ids = shop.categories[category]
      const id = selection[category]
      return ids.length ? !!id && ids.includes(id) : id === undefined
    }) &&
    // a shop's own categories keep their one integration, whose pairing must hold with the selection too
    !pairingError(
      {
        ...selection,
        ...Object.fromEntries(
          Object.entries(shop.own).map(([c, ids]) => [c, ids[0]])
        ),
      },
      available
    )
  )
}

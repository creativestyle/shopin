import type {
  AllAuthServices,
  AllServices,
} from '@core/contracts/core/data-source-interfaces'

/** SHOPin's integration categories. `commerce` is required, every other one is optional. */
export const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth'] as const

export type Category = (typeof CATEGORIES)[number]

export const REQUIRED_CATEGORIES: readonly Category[] = ['commerce']

/** An option an integration accepts, with its default. */
export interface IntegrationOption {
  description: string
  default?: string | number | boolean
  /** The integration cannot start without it: setup refuses a choice that leaves it out. */
  required?: boolean
  /** The variable that gives the option when the shop config does not: setup takes a non-empty value as given. */
  env?: string
}

/** What an integration package declares about itself: one per package, in `src/descriptor.ts`. A shop's own
 * category (declared in the shop config's `categories`) is any other name. */
export interface IntegrationDescriptor<C extends string = Category> {
  category: C
  /** Shown to people, e.g. in the demo's provider switcher. */
  name: string
  description: string
  /** Environment variables the integration reads. */
  env: readonly string[]
  options: Readonly<Record<string, IntegrationOption>>
  /** The options `npm run use demo` gives it in the shop config, e.g. the demo project's own store keys. */
  demo?: IntegrationOptions
  /** Integrations it only works with, per category (e.g. a platform's own sign-in needs that platform's commerce). */
  requires?: Readonly<Partial<Record<Category, string>>>
}

export function defineIntegration<C extends string>(
  descriptor: IntegrationDescriptor<C>
): IntegrationDescriptor<C> {
  return descriptor
}

/** What each category's port serves: the services the BFF calls for that category. */
export interface PortServices {
  commerce: Pick<
    AllServices,
    | 'productService'
    | 'productCollectionService'
    | 'productSearchService'
    | 'navigationService'
    | 'cartService'
    | 'cartPaymentService'
    | 'storeConfigService'
    | 'customerService'
    | 'customerAddressService'
    | 'customerLinkService'
    | 'orderService'
    | 'wishlistService'
  >
  search: Pick<AllServices, 'searchService'>
  cms: Pick<AllServices, 'pageService' | 'layoutService'>
  psp: Pick<AllServices, 'paymentService'>
  auth: AllAuthServices
}

/** A category's port: the provider an integration's module exports under its port token. */
export type Port<C extends Category> = C extends 'auth'
  ? { getAuthServices(): PortServices['auth'] }
  : { getServices(): PortServices[C] }

/**
 * A platform failure, as the shop answers it. `bad-request` is an upstream error the shopper's request caused
 * (e.g. a page beyond the searchable range). A platform rejecting a call our own code got wrong has no kind: it
 * stays a 500, since a valid upstream answer is not a 502 (RFC 9110 §15.6.3).
 */
export type PortErrorKind =
  | 'not-found'
  | 'conflict'
  | 'bad-request'
  | 'bad-gateway'
  | 'unavailable'
  | 'timeout'

/** An integration's reading of its platform's errors; `undefined` leaves the error as it is. */
export type ClassifyError = (error: unknown) => PortErrorKind | undefined

/**
 * What an integration package exports as `integration`: its descriptor, the Nest module to import, and the token
 * under which that module provides the category's port (a provider implementing `Port<category>`).
 */
export interface IntegrationPackage<C extends string = Category> {
  descriptor: IntegrationDescriptor<C>
  module: abstract new (...args: never[]) => unknown
  port: string
  /** Reads the platform's failures; the BFF answers each kind with its status. None: errors pass as thrown. */
  classifyError?: ClassifyError
}

/** next/image's loader: the URL of `src` at `width` (and `quality`), from the host's own image service. */
export type ImageLoader = (params: {
  src: string
  width: number
  quality?: number
}) => string

/**
 * Image hosts an integration serves, and the loader that sizes their images: its package's `./images` entry exports
 * a list of them as `images`. Pure (no Nest, no SDK, no secret): client components bundle it.
 */
export interface ImageSource {
  /** Host names; a subdomain of one matches too. */
  hosts: readonly string[]
  /** None: the host has no image service of its own, and Next's optimizer sizes its images. */
  loader?: ImageLoader
  /** Without a loader: the paths Next's optimizer may fetch, in its `remotePatterns` glob syntax. Default `/**`. */
  pathname?: string
}

/**
 * A CMS's preview: its package's `./preview` entry exports it as `preview` (server only). The origins allowed to
 * frame preview pages (the CMS's editor), and how the storefront's draft route (`/api/draft`) reads the CMS's
 * preview link when it is not `?secret=&slug=&locale=`. Without one, the draft route answers 404.
 */
export interface CmsPreview {
  readRequest?(params: URLSearchParams): {
    secret: string | null
    slug: string | null
    locale: string | null
  }
  /** Exact origins, e.g. `https://app.example.com`. */
  origins: readonly string[]
}

/**
 * The shop config (`config/shop/shopin.config.ts`): one integration per category, by its folder name
 * (`integrations/<integration>/<category>`). With `demo` on, a category may list several; the first is the default.
 * A shop's own categories are declared in `categories` and named in the type: `satisfies ShopConfig<'reviews'>`.
 */
export type ShopConfig<Own extends string = never> = {
  demo: boolean
  categories?: readonly Own[]
  commerce: Choice | Choice[]
} & Partial<Record<Exclude<Category, 'commerce'> | Own, Choice | Choice[]>>

/** An integration by its folder name, or with options it declares: `{ use: 'commercetools', options: { storeKeys } }`. */
export type Choice = string | { use: string; options: IntegrationOptions }

/** The option values a shop config gives one integration, by the names its descriptor declares. The config is committed: no secrets here, those are env variables. */
export type IntegrationOptions = Readonly<Record<string, unknown>>

/** The token under which the BFF provides an integration its options: its port token, suffixed. */
export const optionsToken = (port: string) => `${port}:options`

/** An integration package found in the repository. */
export interface AvailableIntegration {
  /** Its folder name under `integrations/`, the name the shop config uses. */
  id: string
  descriptor: IntegrationDescriptor<string>
}

/** The config checked against the available integrations: per category, the ids in use (first = default). */
export interface ResolvedShop {
  demo: boolean
  categories: Record<Category, string[]>
  /** The shop's own categories, each declared one with the ids in use (none: empty) */
  own: Record<string, string[]>
  /** Per category (SHOPin's or the shop's own) and integration id, the options the config gives it. */
  options: Partial<Record<string, Record<string, IntegrationOptions>>>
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

const isOwnCategory = (name: unknown): name is string =>
  typeof name === 'string' &&
  /^[a-z][a-z0-9]*$/.test(name) &&
  !isCategory(name) &&
  name !== 'demo' &&
  name !== 'categories'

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

  const declared = (config as { categories?: unknown }).categories ?? []
  if (!Array.isArray(declared)) {
    errors.push(
      "categories must list the shop's own categories, e.g. categories: ['reviews']."
    )
  }
  for (const name of Array.isArray(declared) ? declared : []) {
    if (!isOwnCategory(name)) {
      errors.push(
        `categories: "${String(name)}" cannot be a shop's own category; name it in lowercase letters and digits, starting with a letter (it is a key in generated code), and not ${CATEGORIES.join(', ')}, demo or categories.`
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

  for (const [key, value] of entries) {
    if (key === 'demo' || key === 'categories') {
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
    : { ok: true, shop: { demo, categories, own, options } }
}

/** One integration per category (`undefined`: the category is left out), as a demo visitor picks them. */
export type Selection = Partial<Record<Category, string>>

const NONE = 'none'

/** A selection as one URL-safe value (`commerce_search_cms_psp_auth`; no dots: the storefront's proxy skips paths with a dot), for the demo cookie, header and variant. */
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

import {
  CATEGORIES,
  type Category,
  optionsToken,
  type IntegrationPackage,
} from '@core/integration-kit'
import {
  decodeSelection,
  defaultSelection,
  encodeSelection,
  isValidSelection,
  resolveShop,
  type ResolvedShop,
  type Selection,
} from '@core/integration-kit/core'
import { Logger } from '@nestjs/common'
import { config, installed } from '@config/shop'
import './shop-env'

export interface InstalledIntegration {
  id: string
  integration: IntegrationPackage<string>
}

export interface ResolvedIntegrations {
  shop: ResolvedShop
  /** Per category, the installed integrations in config order (first = default); empty when left out. */
  byCategory: Record<Category, InstalledIntegration[]>
  /** Every installed integration, once. */
  all: InstalledIntegration[]
  /** Demo only: per category, the ids left out because their own variables are unset (not those that only require one) */
  leftOut: Partial<Record<string, string[]>>
}

/**
 * The copy of the shop config that setup writes into the wiring (`@config/shop`), checked once at start against the
 * integrations setup installed. The BFF reads that copy only, never config/shop/shopin.config.ts: a config changed
 * without running setup takes effect after the next setup and build.
 */
export function resolveIntegrations(
  shopConfig: unknown,
  packages: readonly InstalledIntegration[],
  env: Readonly<Record<string, string | undefined>> = {}
): ResolvedIntegrations {
  const resolved = resolveInstalled(shopConfig, packages)
  if (env.NODE_ENV === 'production') {
    refuseDemo(resolved)
  }
  // Why each integration is left out: the required variables it lacks (an empty one counts as unset)
  const left = new Map<InstalledIntegration, string>()
  for (const installed of resolved.all) {
    const names = installed.integration.descriptor.env.filter((n) => !env[n])
    if (names.length) {
      left.set(installed, `needs ${names.join(', ')}`)
    }
  }
  if (!left.size) {
    return resolved
  }
  const unset = [...left.keys()]
  // The installed integrations of a category, SHOPin's or the shop's own, in config order
  const inCategory = (category: string) =>
    resolved.all.filter((i) => i.integration.descriptor.category === category)
  // then, until nothing more goes, what requires an integration left out
  for (let more = true; more; ) {
    more = false
    for (const installed of resolved.all.filter((i) => !left.has(i))) {
      const [needed, id] =
        Object.entries(installed.integration.descriptor.requires ?? {}).find(
          ([category, id]) =>
            !inCategory(category).some(
              (other) => other.id === id && !left.has(other)
            )
        ) ?? []
      if (needed) {
        left.set(installed, `requires ${needed} "${id}", which is left out`)
        more = true
      }
    }
  }
  const describe = ([{ id, integration }, reason]: [
    InstalledIntegration,
    string,
  ]) => `${integration.descriptor.category} "${id}" ${reason}`
  // A shop stops; a demo leaves the integration out where its category keeps another one
  const stops = [...left].filter(
    ([{ integration }]) =>
      !resolved.shop.demo ||
      inCategory(integration.descriptor.category).every((other) =>
        left.has(other)
      )
  )
  if (stops.length) {
    throw new Error(
      `The BFF cannot start; set the variables in .env or the environment:\n${stops.map((l) => `  - ${describe(l)}`).join('\n')}`
    )
  }
  new Logger('Shop').warn(
    `Left out of the demo: ${[...left].map(describe).join('; ')}`
  )
  const config: Record<string, unknown> = {
    demo: true,
    allowDemoInProduction: resolved.shop.allowDemoInProduction,
    categories: Object.keys(resolved.shop.own),
    returns: resolved.shop.returns,
  }
  for (const { id, integration } of resolved.all.filter((i) => !left.has(i))) {
    const category = integration.descriptor.category
    const options = resolved.shop.options[category]?.[id]
    config[category] = [
      ...((config[category] as unknown[]) ?? []),
      options ? { use: id, options } : id,
    ]
  }
  const leftOut: ResolvedIntegrations['leftOut'] = {}
  for (const { id, integration } of unset) {
    ;(leftOut[integration.descriptor.category] ??= []).push(id)
  }
  return {
    ...resolveInstalled(
      config,
      packages.filter((installed) => !left.has(installed))
    ),
    leftOut,
  }
}

/** Production serves no demo and no mock (its payments are approved without money), unless the config allows it. */
function refuseDemo({ shop, all }: ResolvedIntegrations) {
  const found = [
    ...(shop.demo ? ['the demo (Fix: npm run use demo off)'] : []),
    ...all
      .filter(({ integration }) => integration.descriptor.mock)
      .map(
        ({ id, integration }) =>
          `${integration.descriptor.category} "${id}", a mock integration (Fix: npm run use ${integration.descriptor.category} <integration>)`
      ),
  ]
  if (found.length && !shop.allowDemoInProduction) {
    throw new Error(
      `The BFF does not start with NODE_ENV=production on:\n${found.map((f) => `  - ${f}`).join('\n')}\n` +
        'Only for a demo store: set allowDemoInProduction: true in config/shop/shopin.config.ts and run npm run setup.'
    )
  }
}

function resolveInstalled(
  shopConfig: unknown,
  packages: readonly InstalledIntegration[]
): ResolvedIntegrations {
  const result = resolveShop(
    shopConfig,
    packages.map(({ id, integration }) => ({
      id,
      descriptor: integration.descriptor,
    }))
  )
  if (!result.ok) {
    throw new Error(
      `The shop config does not match the installed integrations; run npm run setup.\n${result.errors.map((e) => `  - ${e}`).join('\n')}`
    )
  }
  const installed = (category: string, ids: string[]) =>
    ids.map(
      (id) =>
        packages.find(
          (p) => p.id === id && p.integration.descriptor.category === category
        )!
    )
  const byCategory = Object.fromEntries(
    CATEGORIES.map((category) => [
      category,
      installed(category, result.shop.categories[category]),
    ])
  ) as Record<Category, InstalledIntegration[]>
  return {
    shop: result.shop,
    byCategory,
    // the shop's own categories too: the BFF imports their modules (their port); their routes are a BFF feature module
    all: [
      ...CATEGORIES.flatMap((category) => byCategory[category]),
      ...Object.entries(result.shop.own).flatMap(([category, ids]) =>
        installed(category, ids)
      ),
    ],
    leftOut: {},
  }
}

/** Each installed integration's options from the shop config, under its options token (none given: `{}`). */
export function optionProviders({ shop, all }: ResolvedIntegrations) {
  return all.map(({ id, integration }) => ({
    provide: optionsToken(integration.port),
    useValue: shop.options[integration.descriptor.category]?.[id] ?? {},
  }))
}

export const SHOP_INTEGRATIONS = resolveIntegrations(
  config,
  installed,
  process.env
)

/** The integrations one request uses: the config's defaults, or (demo only) the visitor's valid choice. */
export interface RequestSelection {
  selection: Selection
  /** `shop` on the config's defaults, else the encoded selection (with the demo on, the storefront's variant is the
   * encoded selection even on the defaults) */
  key: string
  /** Cart and wishlist cookies of a commerce other than the config's default carry its id */
  cookieSuffix: string | undefined
  /** Every installed commerce's suffix, to tell this request's cookies from the others' */
  otherCookieSuffixes: string[]
}

export const SELECTION = 'SELECTION'

export function selectionFor(
  integrations: ResolvedIntegrations,
  requested: string | undefined
): RequestSelection {
  const defaults = defaultSelection(integrations.shop)
  const available = integrations.all.map(({ id, integration }) => ({
    id,
    descriptor: integration.descriptor,
  }))
  const chosen =
    requested === undefined ? undefined : decodeSelection(requested)
  // anything a visitor cannot use (not installed, a broken pairing) is the defaults
  const selection =
    chosen && isValidSelection(chosen, integrations.shop, available)
      ? chosen
      : defaults
  const suffixOf = (commerce?: string) =>
    commerce === defaults.commerce ? undefined : commerce
  const key = encodeSelection(selection)
  return {
    selection,
    key: key === encodeSelection(defaults) ? 'shop' : key,
    cookieSuffix: suffixOf(selection.commerce),
    otherCookieSuffixes: integrations.byCategory.commerce
      .map(({ id }) => suffixOf(id))
      .filter((suffix): suffix is string => !!suffix),
  }
}

/**
 * A platform's own sign-in: the selected auth integration's descriptor requires the selected commerce. Only then
 * may sign-in hand over a commerce session, and only then do provider tokens reach commerce code.
 */
export function isPlatformSignIn(
  { all }: ResolvedIntegrations,
  { selection }: RequestSelection
) {
  const auth = all.find(
    ({ id, integration }) =>
      id === selection.auth && integration.descriptor.category === 'auth'
  )
  return (
    !!auth &&
    auth.integration.descriptor.requires?.commerce === selection.commerce
  )
}

/** Injection token: whether this request's sign-in is the selected commerce platform's own. */
export const PLATFORM_SIGN_IN = 'PLATFORM_SIGN_IN'

/** The shop's own categories, as the shop config declares them (`categories`): none unless it declares some. */
export type OwnCategory = typeof config extends {
  categories: readonly (infer C extends string)[]
}
  ? C
  : never

/**
 * Whether the shop serves a category at all, SHOPin's or its own: its routes are mounted only then
 * (`...(serves('reviews') ? [ReviewsModule] : [])`), so `npm run use <category> none` takes them down.
 */
export const serves = (
  category: Category | OwnCategory,
  { byCategory, shop }: ResolvedIntegrations = SHOP_INTEGRATIONS
) =>
  (Object.hasOwn(byCategory, category)
    ? byCategory[category as Category]
    : (shop.own[category] ?? [])
  ).length > 0

/**
 * Whether a request can be served without the commerce platform's own sign-in: the shop has no sign-in (guests
 * only), or one that is no platform's own. An auth that requires another commerce cannot pair with this one.
 */
export const outsideSignIn = ({ byCategory }: ResolvedIntegrations) =>
  !byCategory.auth.length ||
  byCategory.auth.some(
    ({ integration }) => !integration.descriptor.requires?.commerce
  )

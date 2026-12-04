import {
  CATEGORIES,
  decodeSelection,
  defaultSelection,
  encodeSelection,
  isValidSelection,
  optionsToken,
  resolveShop,
  type Category,
  type IntegrationPackage,
  type ResolvedShop,
  type Selection,
} from '@core/integration-kit'
import { config, installed } from '@config/shop'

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
}

/**
 * The copy of the shop config that setup writes into the wiring (`@config/shop`), checked once at start against the
 * integrations setup installed. The BFF reads that copy only, never config/shop/shopin.config.ts: a config changed
 * without running setup takes effect after the next setup and build.
 */
export function resolveIntegrations(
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
  }
}

/** Each installed integration's options from the shop config, under its options token (none given: `{}`). */
export function optionProviders({ shop, all }: ResolvedIntegrations) {
  return all.map(({ id, integration }) => ({
    provide: optionsToken(integration.port),
    useValue: shop.options[integration.descriptor.category]?.[id] ?? {},
  }))
}

export const SHOP_INTEGRATIONS = resolveIntegrations(config, installed)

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

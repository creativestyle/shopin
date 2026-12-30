import type {
  AllAuthServices,
  AllServices,
} from '@core/contracts/core/data-source-interfaces'
import type { ReturnsSettings } from '@core/contracts/order/return'

/** SHOPin's integration categories. `commerce` is required (`REQUIRED_CATEGORIES` in `./core`), every other one is optional. */
export const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth'] as const

export type Category = (typeof CATEGORIES)[number]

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
  /** Environment variables the integration needs: unset or empty, the BFF does not start (a demo leaves it out). */
  env: readonly string[]
  /** Environment variables it reads when set. */
  optionalEnv?: readonly string[]
  /** Which of `env` and `optionalEnv` are secret: a shop config with a key named like one is refused. */
  secrets?: readonly string[]
  /** Sample data, sign-in or payments, not a platform: with NODE_ENV=production the BFF does not start on it. */
  mock?: boolean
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
    | 'paidOrderService'
    | 'wishlistService'
  >
  search: Pick<AllServices, 'searchService'>
  /** Without `productMediaService` the CMS links no media to products */
  cms: Pick<AllServices, 'pageService' | 'layoutService'> &
    Partial<Pick<AllServices, 'productMediaService'>>
  psp: Pick<AllServices, 'paymentService'>
  auth: AllAuthServices
}

/** A category's port: the provider an integration's module exports under its port token. */
export type Port<C extends Category> = C extends 'auth'
  ? { getAuthServices(): PortServices['auth'] }
  : { getServices(): PortServices[C] }

/**
 * An integration's start-up check, a singleton provider (it runs while the BFF starts, before any request): `false`
 * only when the platform rejected the credentials; the category then answers 503 until the next start. No answer (a
 * network error, a timeout) is `true`: a platform down for a moment is no reason.
 */
export interface CredentialsCheck {
  check(): Promise<boolean>
}

/**
 * A platform failure, as the shop answers it. `rate-limited` answers 503 like `unavailable`, but is a refusal, not a
 * failure: a circuit breaker does not count it. `bad-request` is an upstream error the shopper's request caused
 * (e.g. a page beyond the searchable range). A platform rejecting a call our own code got wrong has no kind: it
 * stays a 500, since a valid upstream answer is not a 502 (RFC 9110 §15.6.3).
 */
export type PortErrorKind =
  | 'not-found'
  | 'conflict'
  | 'bad-request'
  | 'bad-gateway'
  | 'unavailable'
  | 'rate-limited'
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
  /**
   * psp only: a provider that confirms payments inside the BFF's process (the mock) calls the listener with the
   * payment id, as a real one calls the shop's notify route.
   */
  onPaymentConfirmed?: (listener: (paymentId: string) => void) => void
  /** The `CredentialsCheck` class the module provides and exports (its own token). None: always available. Run for
   * SHOPin's categories only; an integration of a shop's own category is never checked. */
  credentialsCheck?: abstract new (...args: never[]) => CredentialsCheck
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
  /** Host names; a subdomain of one matches too (`matchesImageHost`). A bare domain (`example.com`) is not preconnected. */
  hosts: readonly string[]
  loader: ImageLoader
}

/** Whether an `ImageSource` with these `hosts` serves `host`: one of them, or a subdomain of one. */
export function matchesImageHost(
  hosts: readonly string[],
  host: string
): boolean {
  return hosts.some((h) => host === h || host.endsWith(`.${h}`))
}

/**
 * A CMS's preview: its package's `./preview` entry exports `preview` (server only), a function of the environment
 * (the storefront passes it in; an integration does not reach `process`) that returns it. The origins allowed to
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

/** What a CMS's `./preview` entry exports as `preview`. */
export type CmsPreviewEntry = (
  env: Readonly<Record<string, string | undefined>>
) => CmsPreview

/**
 * The shop config (`config/shop/shopin.config.ts`): one integration per category, by its folder name
 * (`integrations/<integration>/<category>`), and a few shop-wide settings (docs/shop-config.md). With
 * `demo` on, a category may list several; the first is the default. A shop's own categories are declared in
 * `categories` and named in the type: `satisfies ShopConfig<'reviews'>`.
 */
export type ShopConfig<Own extends string = never> = {
  demo: boolean
  /** Demo stores only: lets the BFF start with NODE_ENV=production on the demo or a mock integration. */
  allowDemoInProduction?: boolean
  categories?: readonly Own[]
  /** Self-service returns: the window in days after a delivery and the cost per currency; left out, none. */
  returns?: ReturnsSettings
  commerce: Choice | Choice[]
} & Partial<Record<Exclude<Category, 'commerce'> | Own, Choice | Choice[]>>

/** An integration by its folder name, or with options it declares: `{ use: 'platform', options: { storeKeys } }`. */
export type Choice = string | { use: string; options: IntegrationOptions }

/** The option values a shop config gives one integration, by the names its descriptor declares. The config is committed: no secrets here, those are env variables. */
export type IntegrationOptions = Readonly<Record<string, unknown>>

/** The token under which the BFF provides an integration its options: its port token, suffixed. */
export const optionsToken = (port: string) => `${port}:options`

export * from './retry'
export * from './guest-cart'
